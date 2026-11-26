import type { CausalDiff, CausalTrace } from '../../src/shared/types.js';

export function compareCausalTraces(traceA: CausalTrace, traceB: CausalTrace): CausalDiff {
  // 1. Parameter Diffs
  const parameterDiffs: CausalDiff['parameterDiffs'] = [];
  for (const pA of traceA.parameters) {
    const pB = traceB.parameters.find((b) => b.nrSequencia === pA.nrSequencia && b.cdFuncao === pA.cdFuncao);
    if (!pB || pA.effectiveValue !== pB.effectiveValue || pA.winningLevel !== pB.winningLevel) {
      parameterDiffs.push({
        cdParametro: pA.cdParametro,
        dsParametro: pA.dsParametro,
        cdFuncao: pA.cdFuncao,
        valueA: pA.effectiveValue,
        levelA: `${pA.winningLevel} (${pA.winningScopeLabel})`,
        valueB: pB ? pB.effectiveValue : '(ausente)',
        levelB: pB ? `${pB.winningLevel} (${pB.winningScopeLabel})` : '-',
        impactNote:
          pB && pA.effectiveValue !== pB.effectiveValue
            ? `Valor efetivo divergiu ('${pA.effectiveValue}' vs '${pB.effectiveValue}'), alterando ramos condicionais.`
            : 'Mesmo valor efetivo alcançado por níveis hierárquicos diferentes.',
      });
    }
  }

  // 2. Rule Diffs
  const ruleDiffs: CausalDiff['ruleDiffs'] = [];
  const allRuleIds = Array.from(new Set([...traceA.rules.map((r) => r.ruleId), ...traceB.rules.map((r) => r.ruleId)]));
  for (const rId of allRuleIds) {
    const rA = traceA.rules.find((r) => r.ruleId === rId);
    const rB = traceB.rules.find((r) => r.ruleId === rId);
    const statusA = rA?.status ?? 'ABSENT';
    const statusB = rB?.status ?? 'ABSENT';

    if (statusA !== statusB || rA?.summaryReason !== rB?.summaryReason) {
      const divergingCriteria: CausalDiff['ruleDiffs'][number]['divergingCriteria'] = [];
      const criteriaCols = new Set([
        ...(rA?.criteria.map((c) => c.columnName) ?? []),
        ...(rB?.criteria.map((c) => c.columnName) ?? []),
      ]);
      for (const col of criteriaCols) {
        const cA = rA?.criteria.find((c) => c.columnName === col);
        const cB = rB?.criteria.find((c) => c.columnName === col);
        if (cA?.status !== cB?.status || cA?.actualValue !== cB?.actualValue) {
          divergingCriteria.push({
            columnName: col,
            actualA: cA?.actualValue ?? '-',
            statusA: cA?.status ?? '-',
            actualB: cB?.actualValue ?? '-',
            statusB: cB?.status ?? '-',
          });
        }
      }

      ruleDiffs.push({
        ruleId: rId,
        ruleTable: rA?.ruleTable ?? rB?.ruleTable ?? '-',
        ruleName: rA?.ruleName ?? rB?.ruleName ?? rId,
        statusA,
        statusB,
        divergingCriteria,
      });
    }
  }

  // 3. SQL & Bind Diffs
  const sqlDiffs: CausalDiff['sqlDiffs'] = [];
  const allSqlIds = Array.from(
    new Set([...traceA.sqlStatements.map((s) => s.sqlId), ...traceB.sqlStatements.map((s) => s.sqlId)])
  );
  for (const sqlId of allSqlIds) {
    const sA = traceA.sqlStatements.find((s) => s.sqlId === sqlId);
    const sB = traceB.sqlStatements.find((s) => s.sqlId === sqlId);
    if (sA && !sB) {
      sqlDiffs.push({
        sqlId,
        summary: sA.sqlFulltext.slice(0, 95),
        presence: 'ONLY_A',
        rowsA: sA.rowsProcessed,
        rowsB: null,
        elapsedA: sA.elapsedTimeMs,
        elapsedB: null,
        bindDifferences: sA.binds.map((b) => ({ name: b.name, valueA: b.valueString, valueB: '(não executado)' })),
      });
    } else if (!sA && sB) {
      sqlDiffs.push({
        sqlId,
        summary: sB.sqlFulltext.slice(0, 95),
        presence: 'ONLY_B',
        rowsA: null,
        rowsB: sB.rowsProcessed,
        elapsedA: null,
        elapsedB: sB.elapsedTimeMs,
        bindDifferences: sB.binds.map((b) => ({ name: b.name, valueA: '(não executado)', valueB: b.valueString })),
      });
    } else if (sA && sB) {
      const bindDifferences: Array<{ name: string; valueA: string; valueB: string }> = [];
      for (const bA of sA.binds) {
        const bB = sB.binds.find((x) => x.name === bA.name);
        if (!bB || bA.valueString !== bB.valueString) {
          bindDifferences.push({
            name: bA.name,
            valueA: bA.valueString,
            valueB: bB?.valueString ?? '(ausente)',
          });
        }
      }
      if (bindDifferences.length > 0 || sA.rowsProcessed !== sB.rowsProcessed) {
        sqlDiffs.push({
          sqlId,
          summary: sA.sqlFulltext.slice(0, 95),
          presence: 'BOTH_CHANGED',
          rowsA: sA.rowsProcessed,
          rowsB: sB.rowsProcessed,
          elapsedA: sA.elapsedTimeMs,
          elapsedB: sB.elapsedTimeMs,
          bindDifferences,
        });
      }
    }
  }

  // 4. Branch Diffs
  const branchDiffs: CausalDiff['branchDiffs'] = [];
  for (const pDiff of parameterDiffs) {
    const obj = traceA.plsqlObjects[0];
    if (obj) {
      const branch = obj.annotations.find((a) => a.kind === 'DECISION_BRANCH');
      if (branch) {
        branchDiffs.push({
          objectName: `${obj.owner}.${obj.objectName}`,
          line: branch.line,
          condition: branch.detail,
          pathA: `Entrou com '${pDiff.valueA}' (${pDiff.levelA})`,
          pathB: `Entrou com '${pDiff.valueB}' (${pDiff.levelB})`,
        });
      }
    }
  }

  const payloadA = JSON.stringify(
    {
      traceId: traceA.traceId,
      outcome: traceA.summary.outcomeType,
      headline: traceA.summary.headline,
      context: traceA.context,
      httpResponses: traceA.httpEvents.map((h) => ({ url: h.url, status: h.statusCode, body: h.responseBody })),
    },
    null,
    2
  );

  const payloadB = JSON.stringify(
    {
      traceId: traceB.traceId,
      outcome: traceB.summary.outcomeType,
      headline: traceB.summary.headline,
      context: traceB.context,
      httpResponses: traceB.httpEvents.map((h) => ({ url: h.url, status: h.statusCode, body: h.responseBody })),
    },
    null,
    2
  );

  return {
    traceIdA: traceA.traceId,
    traceIdB: traceB.traceId,
    titleA: traceA.title,
    titleB: traceB.title,
    outcomeA: traceA.summary.outcomeType,
    outcomeB: traceB.summary.outcomeType,
    summaryCounts: {
      parameterDiffs: parameterDiffs.length,
      ruleDiffs: ruleDiffs.length,
      sqlDiffs: sqlDiffs.length,
      branchDiffs: branchDiffs.length,
    },
    parameterDiffs,
    ruleDiffs,
    sqlDiffs,
    branchDiffs,
    payloadA,
    payloadB,
  };
}
