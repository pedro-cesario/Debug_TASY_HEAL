import type { RuleCriterionCheck, RuleEvaluation } from '../../src/shared/types.js';
import { HML_RULE_ROWS } from '../data/tasyHmlFixtures.js';

export interface RuleEvaluateInput {
  ruleTables?: string[];
  context: Record<string, unknown>;
  targetRecord?: Record<string, unknown>;
}

function getContextValue(
  merged: Record<string, unknown>,
  columnName: string
): string {
  const aliases: Record<string, string[]> = {
    CD_ESTABELECIMENTO: ['CD_ESTABELECIMENTO', 'cdEstabelecimento', 'cd_estabelecimento'],
    CD_CONVENIO: ['CD_CONVENIO', 'cdConvenio', 'cd_convenio'],
    CD_SETOR_ATENDIMENTO: ['CD_SETOR_ATENDIMENTO', 'cdSetorAtendimento', 'cd_setor_atendimento'],
    IE_TIPO_ATENDIMENTO: ['IE_TIPO_ATENDIMENTO', 'ieTipoAtendimento', 'ie_tipo_atendimento'],
    IE_EXIGE_GUIA_AUTORIZACAO: ['IE_EXIGE_GUIA_AUTORIZACAO', 'ieExigeGuiaAutorizacao'],
    QT_IDADE: ['QT_IDADE', 'qtIdade', 'idade'],
  };

  const keys = aliases[columnName] ?? [columnName, columnName.toLowerCase()];
  for (const k of keys) {
    if (merged[k] !== undefined && merged[k] !== null && merged[k] !== '') {
      return String(merged[k]);
    }
  }
  return '';
}

export function evaluateTasyRules(input: RuleEvaluateInput): RuleEvaluation[] {
  const mergedContext: Record<string, unknown> = {
    CD_ESTABELECIMENTO: 1,
    CD_CONVENIO: 12,
    CD_SETOR_ATENDIMENTO: 4,
    IE_TIPO_ATENDIMENTO: 1,
    IE_EXIGE_GUIA_AUTORIZACAO: 'S',
    QT_IDADE: 42,
    DT_REFERENCIA: '2026-11-26',
    ...input.context,
    ...(input.targetRecord ?? {}),
  };

  const dtRef = String(mergedContext.DT_REFERENCIA ?? mergedContext.dtReferencia ?? '2026-11-26').slice(0, 10);

  const candidateRows = HML_RULE_ROWS.filter((row) => {
    if (!input.ruleTables || input.ruleTables.length === 0) {
      return true;
    }
    return input.ruleTables.some((t) => t.toUpperCase() === row.ruleTable.toUpperCase());
  }).sort((a, b) => a.priorityOrder - b.priorityOrder);

  const evaluations: RuleEvaluation[] = [];
  let winnerPerTable = new Set<string>();

  for (const row of candidateRows) {
    const criteria: RuleCriterionCheck[] = [];

    // Vigência & Situação
    const inVigencia = dtRef >= row.vigenciaInicio && dtRef <= row.vigenciaFim;
    criteria.push({
      columnName: 'IE_SITUACAO / VIGENCIA',
      label: 'Situação e Vigência',
      operator: 'DATE_WINDOW',
      configuredValue: `Ativa (${row.situacao}) · ${row.vigenciaInicio}..${row.vigenciaFim}`,
      actualValue: dtRef,
      status: row.situacao === 'A' && inVigencia ? 'MATCH' : 'FAIL',
      reason:
        row.situacao !== 'A'
          ? 'Regra marcada como Inativa (IE_SITUACAO = I)'
          : !inVigencia
            ? `Data de referência (${dtRef}) fora da vigência`
            : 'Regra ativa e dentro da vigência',
    });

    let allCriteriaMatch = row.situacao === 'A' && inVigencia;
    const failedReasons: string[] = [];

    for (const [colName, cfg] of Object.entries(row.criteriaConfig)) {
      const actual = getContextValue(mergedContext, colName);

      if (cfg.expected === '*') {
        criteria.push({
          columnName: colName,
          label: cfg.label,
          operator: 'WILDCARD',
          configuredValue: 'NULL (Curinga *)',
          actualValue: actual || '(não informado)',
          status: 'WILDCARD',
          reason: 'Coluna nula na regra (curinga Tasy: aceita qualquer valor)',
        });
        continue;
      }

      if (cfg.operator === 'RANGE') {
        const [minS, maxS] = cfg.expected.split('..');
        const num = Number(actual);
        const ok = !Number.isNaN(num) && num >= Number(minS) && num <= Number(maxS);
        if (!ok) {
          allCriteriaMatch = false;
          failedReasons.push(`${colName}: esperado ${cfg.expected}, real ${actual || 'vazio'}`);
        }
        criteria.push({
          columnName: colName,
          label: cfg.label,
          operator: 'RANGE',
          configuredValue: cfg.expected,
          actualValue: actual || '(vazio)',
          status: ok ? 'MATCH' : 'FAIL',
          reason: ok ? `Valor ${actual} dentro da faixa ${cfg.expected}` : `Fora da faixa (${actual || 'vazio'})`,
        });
        continue;
      }

      const ok = actual.toUpperCase() === cfg.expected.toUpperCase();
      if (!ok) {
        allCriteriaMatch = false;
        failedReasons.push(`${colName}: esperado ${cfg.expected}, real ${actual || 'vazio'}`);
      }
      criteria.push({
        columnName: colName,
        label: cfg.label,
        operator: cfg.operator,
        configuredValue: cfg.expected,
        actualValue: actual || '(vazio)',
        status: ok ? 'MATCH' : 'FAIL',
        reason: ok
          ? `Valor idêntico (${actual})`
          : `Divergência: esperado ${cfg.expected} | real ${actual || 'vazio'}`,
      });
    }

    let status: RuleEvaluation['status'];
    let summaryReason: string;

    if (row.situacao !== 'A' || !inVigencia) {
      status = 'INACTIVE_OR_EXPIRED';
      summaryReason = row.situacao !== 'A' ? 'Regra inativa (IE_SITUACAO = I)' : 'Fora do período de vigência';
    } else if (!allCriteriaMatch) {
      status = 'REJECTED';
      summaryReason = `Descartada em ${failedReasons.length} critério(s): ${failedReasons.join('; ')}`;
    } else if (winnerPerTable.has(row.ruleTable)) {
      status = 'MATCHED_OVERRIDDEN';
      summaryReason = `Compatível, porém preterida por regra de maior prioridade (ordem ${row.priorityOrder})`;
    } else {
      status = 'APPLIED';
      winnerPerTable.add(row.ruleTable);
      summaryReason = `Todos os critérios atendidos com prioridade ${row.priorityOrder}`;
    }

    evaluations.push({
      ruleId: row.ruleId,
      ruleTable: row.ruleTable,
      ruleName: row.ruleName,
      priorityOrder: row.priorityOrder,
      status,
      summaryReason,
      vigenciaInicio: row.vigenciaInicio,
      vigenciaFim: row.vigenciaFim,
      situacao: row.situacao,
      actionOrResult: row.actionOrResult,
      criteria,
    });
  }

  return evaluations;
}
