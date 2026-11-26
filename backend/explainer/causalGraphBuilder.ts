import crypto from 'node:crypto';
import type {
  AnalyzedPlsqlObject,
  CapturedHttpEvent,
  CapturedSqlStatement,
  CausalEdge,
  CausalNode,
  CausalStep,
  CausalTrace,
} from '../../src/shared/types.js';
import { resolveTasyParameters } from '../analyzers/parameterResolver.js';
import { inspectPlsqlObject } from '../analyzers/plsqlAnalyzer.js';
import { evaluateTasyRules } from '../analyzers/ruleEvaluator.js';
import { getCaptureHttpEvents, getCaptureSqlEvents, saveCausalTrace } from '../storage/sqlite.js';

export interface BuildCausalInput {
  title?: string;
  captureId?: string;
  httpEventId?: string;
  sqlId?: string;
  cdFuncao?: number;
  objectName?: string;
  context?: Record<string, unknown>;
  targetRecord?: Record<string, unknown>;
  persist?: boolean;
  fixedTraceId?: string;
}

const FUNCAO_TO_OBJECT: Record<number, { owner: string; name: string; ruleTables: string[] }> = {
  6001: { owner: 'TASY', name: 'FECHAR_CONTA_PACIENTE', ruleTables: ['REGRA_CONSISTENCIA_CONTA'] },
  4120: { owner: 'TASY', name: 'CTB_GERAR_RAZAO', ruleTables: [] },
  2310: { owner: 'TASY', name: 'PEP_VALIDAR_PRESCRICAO', ruleTables: ['REGRA_AUTORIZACAO_SADT'] },
};

export async function buildCausalTrace(input: BuildCausalInput): Promise<CausalTrace> {
  const traceId = input.fixedTraceId || `trace_${crypto.randomBytes(5).toString('hex')}`;
  const ctx: Record<string, unknown> = { ...(input.context ?? {}) };

  let httpEvents: CapturedHttpEvent[] = [];
  let sqlStatements: CapturedSqlStatement[] = [];

  if (input.captureId) {
    const allHttp = getCaptureHttpEvents(input.captureId);
    const allSql = getCaptureSqlEvents(input.captureId);
    if (input.httpEventId) {
      const matchHttp = allHttp.find((h) => h.id === input.httpEventId);
      httpEvents = matchHttp ? [matchHttp] : allHttp;
      sqlStatements = matchHttp
        ? allSql.filter((s) => matchHttp.correlatedSqlIds.includes(s.id) || s.correlatedHttpId === matchHttp.id)
        : allSql;
    } else if (input.sqlId) {
      sqlStatements = allSql.filter((s) => s.sqlId === input.sqlId);
      const linkedHttpIds = new Set(sqlStatements.map((s) => s.correlatedHttpId).filter(Boolean));
      httpEvents = allHttp.filter((h) => linkedHttpIds.has(h.id));
    } else {
      httpEvents = allHttp;
      sqlStatements = allSql;
    }
  }

  // Infer cdFuncao & objectName from HTTP/SQL if not passed explicitly
  let cdFuncao = input.cdFuncao ? Number(input.cdFuncao) : undefined;
  if (!cdFuncao && httpEvents.length > 0) {
    const code = httpEvents[0]?.activeFeatureCode;
    if (code && !Number.isNaN(Number(code))) {
      cdFuncao = Number(code);
    }
  }
  if (!cdFuncao && ctx.CD_FUNCAO) {
    cdFuncao = Number(ctx.CD_FUNCAO);
  }

  // Merge request payload object fields into context if available
  for (const ev of httpEvents) {
    if (Array.isArray(ev.requestBody)) {
      for (const item of ev.requestBody) {
        if (item && typeof item === 'object' && 'valor' in item && item.valor && typeof item.valor === 'object') {
          Object.assign(ctx, item.valor as Record<string, unknown>);
        }
      }
    }
  }

  if (input.targetRecord) {
    Object.assign(ctx, input.targetRecord);
  }

  let objectName = input.objectName?.toUpperCase().replace(/^TASY\./, '');
  if (!objectName && cdFuncao && FUNCAO_TO_OBJECT[cdFuncao]) {
    objectName = FUNCAO_TO_OBJECT[cdFuncao].name;
  }
  if (!objectName && sqlStatements.length > 0 && sqlStatements[0].plsqlEntryObject) {
    objectName = sqlStatements[0].plsqlEntryObject.replace(/^TASY\./, '');
  }
  if (!objectName) {
    objectName = 'FECHAR_CONTA_PACIENTE';
    cdFuncao = cdFuncao ?? 6001;
  }

  const analyzedObj = await inspectPlsqlObject('TASY', objectName);
  const plsqlObjects: AnalyzedPlsqlObject[] = analyzedObj ? [analyzedObj] : [];

  const parameters = resolveTasyParameters({
    cdFuncao,
    context: {
      cdEstabelecimento: Number(ctx.CD_ESTABELECIMENTO ?? ctx.cdEstabelecimento ?? 1),
      cdEmpresa: ctx.CD_EMPRESA ? Number(ctx.CD_EMPRESA) : undefined,
      cdPerfil: Number(ctx.CD_PERFIL ?? ctx.cdPerfil ?? 12),
      nmUsuario: String(ctx.NM_USUARIO ?? ctx.nmUsuario ?? 'adm'),
    },
  });

  const ruleTablesFromCode = analyzedObj
    ? analyzedObj.tablesRead.filter((t) => t.startsWith('REGRA_'))
    : [];
  const defaultRuleTables = cdFuncao && FUNCAO_TO_OBJECT[cdFuncao] ? FUNCAO_TO_OBJECT[cdFuncao].ruleTables : [];
  const ruleTables = Array.from(new Set([...ruleTablesFromCode, ...defaultRuleTables]));

  const rules =
    ruleTables.length > 0
      ? evaluateTasyRules({
          ruleTables,
          context: ctx,
          targetRecord: input.targetRecord,
        })
      : [];

  // Determine outcome type & headline
  const blockedHttp = httpEvents.find((h) => h.isBusinessRuleBlock);
  const zeroRowSql = sqlStatements.find((s) => s.rowsProcessed === 0 && /W_CTB_RAZAO/i.test(s.sqlFulltext));
  const appliedRules = rules.filter((r) => r.status === 'APPLIED');
  const warnings: string[] = [];

  for (const obj of plsqlObjects) {
    warnings.push(...obj.gttWarnings);
    if (obj.dynamicSqlDetected) {
      warnings.push(`SQL dinâmico (EXECUTE IMMEDIATE) encontrado em ${obj.owner}.${obj.objectName}`);
    }
    for (const inv of obj.invalidDependencies) {
      warnings.push(`Dependência marcada como INVALID no Oracle: ${inv}`);
    }
    for (const trg of obj.triggersTouched) {
      if (trg.status === 'ENABLED') {
        warnings.push(`Trigger ENABLED acoplada: ${trg.triggerName} (${trg.triggeringEvent} em ${trg.tableName})`);
      }
    }
  }
  for (const s of sqlStatements) {
    warnings.push(...s.warnings);
  }
  const uniqueWarnings = Array.from(new Set(warnings));

  const errorHttp = httpEvents.find((h) => h.statusCode >= 500);

  let outcomeType: CausalTrace['summary']['outcomeType'] = 'SUCCESS';
  let headline = `Execução analisada para ${objectName} sem bloqueios ativos.`;

  if (blockedHttp) {
    outcomeType = 'BUSINESS_RULE_BLOCK';
    headline = blockedHttp.businessRuleMessage || 'Bloqueio por regra de negócio no TasyAppServer.';
  } else if (errorHttp) {
    outcomeType = 'ERROR';
    headline = `Erro HTTP ${errorHttp.statusCode} em ${errorHttp.serviceName}/${errorHttp.methodName}.`;
  } else if (zeroRowSql || (objectName === 'CTB_GERAR_RAZAO' && analyzedObj?.gttWarnings.length)) {
    outcomeType = 'EMPTY_RESULT';
    headline =
      'Resultado vazio na consulta à GTT W_CTB_RAZAO: TRUNCATE/isolamento de sessão SYS$SESSION ou divergência de NM_USUARIO.';
  } else if (appliedRules.some((r) => r.actionOrResult.includes('BLOQUEIO'))) {
    outcomeType = 'BUSINESS_RULE_BLOCK';
    const blocking = appliedRules.find((r) => r.actionOrResult.includes('BLOQUEIO'))!;
    headline = `${blocking.ruleName} aplicou bloqueio: ${blocking.actionOrResult}`;
  } else if (httpEvents.length === 0 && sqlStatements.length === 0) {
    outcomeType = 'STATIC_MAP';
    headline = `Mapa causal estático + contexto (${objectName}) avaliado com ${parameters.length} parâmetro(s) e ${rules.length} regra(s).`;
  } else if (appliedRules.length > 0) {
    headline = `Fluxo concluído com ${appliedRules[0].ruleName} aplicada e ${sqlStatements.length} SQL(s) executados.`;
  }

  // Construct Graph Nodes, Edges & Narrative Steps
  const nodes: CausalNode[] = [];
  const edges: CausalEdge[] = [];
  const steps: CausalStep[] = [];
  let stepOrder = 1;

  const entryNodeId = 'node_entry';
  if (httpEvents.length > 0) {
    const h = httpEvents[0];
    nodes.push({
      id: entryNodeId,
      type: 'HTTP_REQUEST',
      label: `${h.serviceName}/${h.methodName}`,
      subtitle: `HTTP ${h.statusCode} · ${h.durationMs}ms`,
      status: h.isBusinessRuleBlock ? 'ERROR' : 'EXECUTED',
      timing: { startMs: 0, durationMs: h.durationMs },
      details: { url: h.url, activeFeatureCode: h.activeFeatureCode, requestBody: h.requestBody },
    });
    steps.push({
      order: stepOrder++,
      nodeId: entryNodeId,
      category: 'ENTRADA',
      title: `Requisição ${h.serviceName}/${h.methodName} (Função ${cdFuncao ?? '-'})`,
      explanation: `Chamada recebida pelo TasyAppServer em ${h.durationMs}ms com contexto Estab=${
        ctx.CD_ESTABELECIMENTO ?? ctx.cdEstabelecimento ?? 1
      }, Perfil=${ctx.CD_PERFIL ?? ctx.cdPerfil ?? 12}, Convênio=${ctx.CD_CONVENIO ?? ctx.cdConvenio ?? '-'}.`,
      evidence: { statusCode: h.statusCode, featureRoute: h.featureRoute, payload: h.requestBody },
    });
  } else {
    nodes.push({
      id: entryNodeId,
      type: 'FUNCTION',
      label: `Função ${cdFuncao ?? '-'} · ${objectName}`,
      subtitle: 'Análise Direta + Contexto',
      status: 'EXECUTED',
      details: { cdFuncao, context: ctx },
    });
    steps.push({
      order: stepOrder++,
      nodeId: entryNodeId,
      category: 'ENTRADA',
      title: `Alvo ${objectName} (Função ${cdFuncao ?? '-'})`,
      explanation: `Avaliação iniciada diretamente sobre ${objectName} com contexto Estab=${
        ctx.CD_ESTABELECIMENTO ?? ctx.cdEstabelecimento ?? 1
      }, Perfil=${ctx.CD_PERFIL ?? ctx.cdPerfil ?? 12}.`,
      evidence: ctx,
    });
  }

  // Parameters nodes
  parameters.forEach((param, idx) => {
    const pNodeId = `node_param_${param.nrSequencia}`;
    nodes.push({
      id: pNodeId,
      type: 'PARAMETER',
      label: `Param ${param.nrSequencia} = '${param.effectiveValue}'`,
      subtitle: `${param.cdParametro} (${param.winningLevel})`,
      status: param.isOverridden ? 'OVERRIDDEN' : 'APPLIED',
      details: { ...param },
    });
    edges.push({
      from: entryNodeId,
      to: pNodeId,
      relation: 'READS_PARAM',
      label: `Nível ${param.winningLevel}`,
    });
    steps.push({
      order: stepOrder++,
      nodeId: pNodeId,
      category: 'PARAMETRO',
      title: `Parâmetro ${param.nrSequencia} (${param.cdParametro}) = '${param.effectiveValue}'`,
      explanation: param.isOverridden
        ? `Valor '${param.effectiveValue}' definido em ${param.winningScopeLabel} sobrescreveu o padrão global '${param.defaultValue}'.`
        : `Aplicado valor padrão global '${param.effectiveValue}' (sem sobrescrita para o contexto atual).`,
      evidence: { overrideStack: param.overrideStack, sourceTable: param.sourceTable },
    });
    if (idx === 0 && analyzedObj) {
      edges.push({ from: pNodeId, to: 'node_plsql_main', relation: 'TRIGGERS', label: 'Controla desvio IF' });
    }
  });

  // Main PL/SQL object node
  if (analyzedObj) {
    const plsqlId = 'node_plsql_main';
    nodes.push({
      id: plsqlId,
      type: 'PROCEDURE',
      label: `${analyzedObj.owner}.${analyzedObj.objectName}`,
      subtitle: `${analyzedObj.objectType} · ${analyzedObj.annotations.length} anotações`,
      status: analyzedObj.status === 'INVALID' ? 'ERROR' : 'EXECUTED',
      sourceRef: {
        owner: analyzedObj.owner,
        objectName: analyzedObj.objectName,
        objectType: analyzedObj.objectType,
        lineStart: 1,
        lineEnd: analyzedObj.sourceLines.length,
      },
      details: {
        tablesRead: analyzedObj.tablesRead,
        tablesWritten: analyzedObj.tablesWritten,
        dynamicSqlDetected: analyzedObj.dynamicSqlDetected,
      },
    });
    if (parameters.length === 0) {
      edges.push({ from: entryNodeId, to: plsqlId, relation: 'CALLS', label: 'Executa rotina' });
    }

    const firstBranch = analyzedObj.annotations.find((a) => a.kind === 'DECISION_BRANCH');
    if (firstBranch) {
      steps.push({
        order: stepOrder++,
        nodeId: plsqlId,
        category: 'PLSQL',
        title: `Desvio estrutural em ${analyzedObj.objectName} (linha ${firstBranch.line})`,
        explanation: `Rotina avaliou "${firstBranch.detail}" após resolver os parâmetros e consultar ${
          analyzedObj.tablesRead.join(', ') || 'tabelas base'
        }.`,
        evidence: { line: firstBranch.line, annotations: analyzedObj.annotations.slice(0, 5) },
      });
    }

    // Triggers & GTT Warnings
    analyzedObj.triggersTouched.forEach((trg, idx) => {
      const tId = `node_trg_${idx}`;
      nodes.push({
        id: tId,
        type: 'TRIGGER',
        label: trg.triggerName,
        subtitle: `${trg.triggerType} ${trg.triggeringEvent} em ${trg.tableName}`,
        status: 'WARNING',
        details: { ...trg },
      });
      edges.push({ from: plsqlId, to: tId, relation: 'TRIGGERS', label: trg.triggeringEvent });
    });

    if (analyzedObj.gttWarnings.length > 0) {
      const gttId = 'node_gtt_alert';
      nodes.push({
        id: gttId,
        type: 'GTT',
        label: 'Alerta GTT (SYS$SESSION)',
        subtitle: analyzedObj.gttWarnings[0].slice(0, 48),
        status: 'WARNING',
        details: { warnings: analyzedObj.gttWarnings },
      });
      edges.push({ from: plsqlId, to: gttId, relation: 'POPULATES_GTT', label: 'Escopo de sessão' });
      steps.push({
        order: stepOrder++,
        nodeId: gttId,
        category: 'ALERTA',
        title: 'Armadilha GTT / Sessão Oracle detectada',
        explanation: analyzedObj.gttWarnings.join(' '),
        evidence: { gttWarnings: analyzedObj.gttWarnings, userContext: analyzedObj.userContextDependencies },
      });
    }
  }

  // Rule nodes
  const parentForRules = analyzedObj ? 'node_plsql_main' : entryNodeId;
  rules.forEach((rule) => {
    const rId = `node_rule_${rule.ruleId}`;
    nodes.push({
      id: rId,
      type: 'RULE',
      label: rule.ruleName,
      subtitle: `${rule.ruleTable} · Ordem ${rule.priorityOrder}`,
      status:
        rule.status === 'APPLIED'
          ? 'APPLIED'
          : rule.status === 'MATCHED_OVERRIDDEN'
            ? 'OVERRIDDEN'
            : 'REJECTED',
      details: { ...rule },
    });
    edges.push({
      from: parentForRules,
      to: rId,
      relation: 'EVALUATES_RULE',
      label: rule.status,
    });

    if (rule.status === 'APPLIED' || rule.status === 'REJECTED') {
      steps.push({
        order: stepOrder++,
        nodeId: rId,
        category: 'REGRA',
        title: `${rule.status === 'APPLIED' ? 'Regra Aplicada' : 'Regra Descartada'}: ${rule.ruleName}`,
        explanation: `${rule.summaryReason}. Efeito: ${rule.actionOrResult}`,
        evidence: { criteria: rule.criteria },
      });
    }
  });

  // SQL nodes
  sqlStatements.forEach((sql, idx) => {
    const sId = `node_sql_${idx}`;
    nodes.push({
      id: sId,
      type: 'SQL',
      label: `SQL ${sql.sqlId}`,
      subtitle: `${sql.rowsProcessed} linha(s) · ${sql.elapsedTimeMs}ms`,
      status: sql.warnings.length > 0 ? 'WARNING' : 'EXECUTED',
      details: { ...sql },
    });
    edges.push({
      from: analyzedObj ? 'node_plsql_main' : entryNodeId,
      to: sId,
      relation: 'EXECUTES_SQL',
      label: `${sql.rowsProcessed} rows`,
    });
    steps.push({
      order: stepOrder++,
      nodeId: sId,
      category: 'SQL_DADOS',
      title: `SQL ${sql.sqlId} (${sql.rowsProcessed} linhas em ${sql.elapsedTimeMs}ms)`,
      explanation: `Executado por ${sql.plsqlEntryObject ?? 'sessão Oracle'} com binds [${sql.binds
        .map((b) => `${b.name}=${b.valueString}`)
        .join(', ')}].`,
      evidence: { sqlWithBinds: sql.sqlWithBinds, plan: sql.plan, warnings: sql.warnings },
    });
  });

  // Final Result node
  const resultNodeId = 'node_result';
  nodes.push({
    id: resultNodeId,
    type: 'RESULT',
    label:
      outcomeType === 'BUSINESS_RULE_BLOCK'
        ? 'Bloqueio por Regra'
        : outcomeType === 'EMPTY_RESULT'
          ? 'Retorno Vazio (0 linhas)'
          : outcomeType === 'STATIC_MAP'
            ? 'Mapa Causal Gerado'
            : 'Execução Concluída',
    subtitle: headline.slice(0, 64),
    status:
      outcomeType === 'BUSINESS_RULE_BLOCK' || outcomeType === 'ERROR'
        ? 'ERROR'
        : outcomeType === 'EMPTY_RESULT'
          ? 'WARNING'
          : 'APPLIED',
    details: { outcomeType, headline },
  });

  const lastRule = appliedRules[0];
  if (lastRule) {
    edges.push({
      from: `node_rule_${lastRule.ruleId}`,
      to: resultNodeId,
      relation: outcomeType === 'BUSINESS_RULE_BLOCK' ? 'BLOCKED_BY' : 'PRODUCED',
      label: outcomeType === 'BUSINESS_RULE_BLOCK' ? 'Bloqueio' : 'Resultado',
    });
  } else if (sqlStatements.length > 0) {
    edges.push({
      from: `node_sql_${sqlStatements.length - 1}`,
      to: resultNodeId,
      relation: 'PRODUCED',
      label: 'Saída',
    });
  } else {
    edges.push({
      from: analyzedObj ? 'node_plsql_main' : entryNodeId,
      to: resultNodeId,
      relation: 'PRODUCED',
      label: 'Síntese',
    });
  }

  steps.push({
    order: stepOrder++,
    nodeId: resultNodeId,
    category: 'RESULTADO',
    title: `Desfecho: ${outcomeType}`,
    explanation: headline,
    evidence: { warnings: uniqueWarnings },
  });

  const trace: CausalTrace = {
    traceId,
    title:
      input.title ||
      (httpEvents[0]
        ? `${httpEvents[0].serviceName}/${httpEvents[0].methodName} · Função ${cdFuncao ?? '-'}`
        : `Análise Causal ${objectName} (Função ${cdFuncao ?? '-'})`),
    createdAt: new Date().toISOString(),
    mode: input.captureId ? 'LIVE_CAPTURE' : 'STATIC_AND_CONTEXT',
    captureId: input.captureId,
    tags: [
      cdFuncao ? `F-${cdFuncao}` : 'TASY',
      objectName,
      outcomeType === 'BUSINESS_RULE_BLOCK' ? 'BLOQUEIO' : outcomeType,
    ],
    notes: '',
    context: ctx,
    summary: {
      outcomeType,
      headline,
      totalHttpCalls: httpEvents.length,
      totalSqlStatements: sqlStatements.length,
      totalProcedures: plsqlObjects.length,
      totalParametersEvaluated: parameters.length,
      totalRulesEvaluated: rules.length,
      appliedRulesCount: appliedRules.length,
      warnings: uniqueWarnings,
    },
    nodes,
    edges,
    steps,
    parameters,
    rules,
    sqlStatements,
    httpEvents,
    plsqlObjects,
  };

  if (input.persist !== false) {
    saveCausalTrace(trace);
  }

  return trace;
}
