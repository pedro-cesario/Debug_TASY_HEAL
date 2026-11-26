import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import type {
  CapturedHttpEvent,
  CapturedSqlStatement,
  CaptureSession,
  HealthStatus,
  SelectPreviewResult,
  SqlPlanStep,
} from '../../src/shared/types.js';
import { compareParameterContexts, resolveTasyParameters } from '../analyzers/parameterResolver.js';
import { inspectPlsqlObject, listInspectableObjects, searchPlsqlSource } from '../analyzers/plsqlAnalyzer.js';
import { evaluateTasyRules } from '../analyzers/ruleEvaluator.js';
import { env, getMaskedConnectString } from '../config/env.js';
import {
  DEBUGGER_MODULE_TAG,
  getOracleState,
  withTaggedReadOnlyOracleConnection,
} from '../config/oraclePool.js';
import { buildSimulatedEventsForScenario, HML_ORACLE_SESSIONS } from '../data/tasyHmlFixtures.js';
import { getCatalogObjectDetails, getCatalogSummary, refreshCatalog, searchCatalog } from '../discovery/catalogDiscovery.js';
import { buildCausalTrace } from '../explainer/causalGraphBuilder.js';
import { compareCausalTraces } from '../explainer/diffEngine.js';
import { renderTraceMarkdown, streamTraceZipBundle } from '../explainer/exportService.js';
import { correlateHttpAndSql } from '../oracleTracer/correlationEngine.js';
import {
  executeTasyServiceEndpoint,
  getTasySessionState,
  loginTasyAppServer,
  logoutTasyAppServer,
  setActiveProxyCaptureId,
  toggleTasyNativeTrace,
} from '../proxy/tasyProxyServer.js';
import {
  getCaptureById,
  getCaptureHttpEvents,
  getCaptureSqlEvents,
  getCausalTrace,
  getStorageCounts,
  insertHttpEvent,
  insertSqlEvent,
  listCaptures,
  listCausalTraces,
  saveCapture,
  updateCaptureMeta,
  updateTraceMeta,
} from '../storage/sqlite.js';
import { broadcastLiveTrace } from './wsServer.js';

const livePollTimers = new Map<string, NodeJS.Timeout>();

const FORBIDDEN_SQL_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COMMIT|ROLLBACK|EXEC|EXECUTE|BEGIN|DECLARE|CALL)\b/i;

export function validateReadOnlySelectSql(sqlRaw: string): { ok: boolean; error?: string; normalized: string } {
  const cleaned = sqlRaw
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim()
    .replace(/;+$/, '')
    .trim();

  if (!cleaned) {
    return { ok: false, error: 'Consulta SQL vazia.', normalized: '' };
  }
  if (cleaned.includes(';')) {
    return { ok: false, error: 'Múltiplas instruções SQL não são permitidas no Preview Read-Only.', normalized: '' };
  }
  if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
    return { ok: false, error: 'Apenas instruções SELECT (ou CTE WITH ... SELECT) são permitidas.', normalized: '' };
  }
  if (FORBIDDEN_SQL_KEYWORDS.test(cleaned)) {
    return {
      ok: false,
      error: 'Instrução bloqueada pelo Read-Only Guard: comandos DML/DDL/PL-SQL não são permitidos.',
      normalized: '',
    };
  }
  return { ok: true, normalized: cleaned };
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // 1. Saúde, configuração e capacidades
  router.get('/health', (_req, res) => {
    const oracle = getOracleState();
    const tasy = getTasySessionState();
    const counts = getStorageCounts();

    const payload: HealthStatus = {
      status: oracle.connected || env.ALLOW_HML_SIMULATION ? 'OK' : 'DEGRADED',
      mode: oracle.mode,
      oracle: {
        connected: oracle.connected,
        thickMode: oracle.thickMode,
        connectStringMasked: getMaskedConnectString(),
        latencyMs: oracle.latencyMs,
        moduleTag: DEBUGGER_MODULE_TAG,
        message: oracle.message,
      },
      tasyAppServer: {
        url: env.TASY_APP_URL,
        reachable: tasy.reachable,
        version: tasy.version,
        clients: tasy.clients,
        authenticatedUser: tasy.authenticatedUser,
        crsfActive: tasy.crsfActive,
        traceActive: tasy.traceActive,
        cdEstabelecimento: tasy.cdEstabelecimento,
        cdPerfil: tasy.cdPerfil,
      },
      sqlite: {
        ok: true,
        ...counts,
      },
      safeReadOnly: env.SAFE_READ_ONLY,
    };
    res.json(payload);
  });

  router.get('/capabilities', (_req, res) => {
    const oracle = getOracleState();
    res.json({
      mode: oracle.mode,
      capabilities: oracle.capabilities,
      message: oracle.message,
    });
  });

  // 2. Catálogo Tasy
  router.get('/catalog/summary', async (_req, res) => {
    const summary = await getCatalogSummary();
    res.json(summary);
  });

  router.post('/catalog/refresh', async (req, res) => {
    const owner = typeof req.body?.owner === 'string' ? req.body.owner : 'TASY';
    const summary = await refreshCatalog(owner);
    res.json(summary);
  });

  router.get('/catalog/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const category = typeof req.query.type === 'string' ? req.query.type : 'ALL';
    const limit = Number(req.query.limit ?? 50);
    const items = await searchCatalog(q, category, Number.isNaN(limit) ? 50 : limit);
    res.json({ items });
  });

  router.get('/catalog/table/:owner/:name', async (req, res) => {
    const item = await getCatalogObjectDetails(req.params.owner, req.params.name);
    if (!item) {
      res.status(404).json({ error: 'Objeto não encontrado no catálogo.' });
      return;
    }
    res.json(item);
  });

  // 3. TasyAppServer Auth, Trace Toggle & Manual Execution
  router.post('/tasy/auth/login', async (req, res) => {
    const schema = z.object({
      username: z.string().optional(),
      password: z.string().optional(),
      cdEstabelecimento: z.coerce.number().int().optional(),
      cdPerfil: z.coerce.number().int().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Parâmetros de login inválidos.' });
      return;
    }
    const session = await loginTasyAppServer(parsed.data);
    res.json(session);
  });

  router.post('/tasy/auth/logout', (_req, res) => {
    res.json(logoutTasyAppServer());
  });

  router.post('/tasy/trace/toggle', async (req, res) => {
    const active = Boolean(req.body?.active);
    const result = await toggleTasyNativeTrace(active);
    res.json(result);
  });

  router.post('/tasy/execute', async (req, res) => {
    const schema = z.object({
      servicePath: z.string().min(1),
      method: z.string().optional(),
      body: z.unknown().optional(),
      activeFeatureCode: z.string().optional(),
      captureId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload inválido para execução no TasyAppServer.' });
      return;
    }
    const result = await executeTasyServiceEndpoint(parsed.data);
    res.json(result);
  });

  // 4. Oracle V$SESSION Monitor (excluindo MODULE = 'DEBUG_TASY_HML')
  router.get('/oracle/sessions', async (req, res) => {
    const filter = typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : '';
    const oracle = getOracleState();
    let sessions = HML_ORACLE_SESSIONS;

    if (oracle.mode === 'ORACLE_LIVE' && oracle.capabilities.vSession) {
      const liveSessions = await withTaggedReadOnlyOracleConnection('LIST_SESSIONS', 'monitor', async (conn) => {
        const result = await conn.execute(
          `SELECT sid, serial#, username, osuser, machine, program, module, action, client_identifier, status, sql_id, prev_sql_id, event, TO_CHAR(logon_time, 'YYYY-MM-DD HH24:MI:SS') logon_time, last_call_et
             FROM v$session
            WHERE type = 'USER'
              AND NVL(module, 'NONE') <> :tag
            ORDER BY last_call_et ASC`,
          { tag: DEBUGGER_MODULE_TAG },
          { outFormat: 4002 }
        );
        return ((result.rows ?? []) as Array<Record<string, unknown>>).map((r) => ({
          sid: Number(r.SID),
          serial: Number(r['SERIAL#']),
          username: String(r.USERNAME ?? ''),
          osuser: String(r.OSUSER ?? ''),
          machine: String(r.MACHINE ?? ''),
          program: String(r.PROGRAM ?? ''),
          module: String(r.MODULE ?? ''),
          action: String(r.ACTION ?? ''),
          clientIdentifier: String(r.CLIENT_IDENTIFIER ?? ''),
          status: (String(r.STATUS) === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE') as 'ACTIVE' | 'INACTIVE',
          sqlId: r.SQL_ID ? String(r.SQL_ID) : null,
          prevSqlId: r.PREV_SQL_ID ? String(r.PREV_SQL_ID) : null,
          event: String(r.EVENT ?? ''),
          logonTime: String(r.LOGON_TIME ?? ''),
          lastCallEt: Number(r.LAST_CALL_ET ?? 0),
        }));
      });
      if (liveSessions) {
        sessions = liveSessions;
      }
    }

    const filtered = filter
      ? sessions.filter((s) =>
          [s.username, s.osuser, s.machine, s.program, s.module, s.action, String(s.sid)]
            .join(' ')
            .toLowerCase()
            .includes(filter)
        )
      : sessions;

    res.json({ sessions: filtered, mode: oracle.mode });
  });

  // 5. Captura ao Vivo (Start / Stop / List / Detail)
  router.post('/capture/start', async (req, res) => {
    const schema = z.object({
      title: z.string().min(1).max(200).default('Captura Tasy HML'),
      enableProxyCapture: z.boolean().default(true),
      enableTasyNativeTrace: z.boolean().default(false),
      enableDbmsMonitor: z.boolean().default(false),
      pollingIntervalMs: z.coerce.number().int().min(250).max(5000).default(750),
      oracleTargets: z
        .array(
          z.object({
            sid: z.number().optional(),
            serial: z.number().optional(),
            username: z.string().optional(),
            machine: z.string().optional(),
            module: z.string().optional(),
          })
        )
        .default([]),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Configuração de captura inválida.' });
      return;
    }

    const captureId = `cap_${crypto.randomBytes(4).toString('hex')}`;
    const startedAt = new Date().toISOString();
    const session: CaptureSession = {
      captureId,
      title: parsed.data.title,
      status: 'RECORDING',
      startedAt,
      enableProxyCapture: parsed.data.enableProxyCapture,
      enableTasyNativeTrace: parsed.data.enableTasyNativeTrace,
      enableDbmsMonitor: parsed.data.enableDbmsMonitor,
      pollingIntervalMs: parsed.data.pollingIntervalMs,
      oracleTargets: parsed.data.oracleTargets,
      tags: ['LIVE'],
      notes: '',
      httpCount: 0,
      sqlCount: 0,
      warningCount: 0,
    };

    saveCapture(session);
    if (parsed.data.enableProxyCapture) {
      setActiveProxyCaptureId(captureId);
    }
    if (parsed.data.enableTasyNativeTrace) {
      await toggleTasyNativeTrace(true);
    }

    broadcastLiveTrace({
      type: 'CAPTURE_STATUS',
      captureId,
      timestamp: startedAt,
      payload: session,
    });

    // Stream realistic live events in HML simulation mode so live timeline updates smoothly
    const oracle = getOracleState();
    if (oracle.mode === 'HML_SIMULATED') {
      const sim = buildSimulatedEventsForScenario(captureId, 'CONTA_CONVENIO_BLOQUEIO');
      const queue: Array<{ kind: 'HTTP' | 'SQL'; item: CapturedHttpEvent | CapturedSqlStatement }> = [
        { kind: 'HTTP', item: { ...sim.httpEvents[0], timestampMs: Date.now() } },
        { kind: 'SQL', item: { ...sim.sqlEvents[0], timestampMs: Date.now() + 20 } },
        { kind: 'HTTP', item: { ...sim.httpEvents[1], timestampMs: Date.now() + 120 } },
        { kind: 'SQL', item: { ...sim.sqlEvents[1], timestampMs: Date.now() + 140 } },
        { kind: 'SQL', item: { ...sim.sqlEvents[2], timestampMs: Date.now() + 185 } },
      ];
      let stepIdx = 0;
      const timer = setInterval(() => {
        const current = getCaptureById(captureId);
        if (!current || current.status !== 'RECORDING' || stepIdx >= queue.length) {
          clearInterval(timer);
          livePollTimers.delete(captureId);
          return;
        }
        const entry = queue[stepIdx++];
        if (entry.kind === 'HTTP') {
          const ev = entry.item as CapturedHttpEvent;
          insertHttpEvent(ev);
          broadcastLiveTrace({
            type: 'HTTP_EVENT',
            captureId,
            timestamp: new Date().toISOString(),
            payload: ev,
          });
        } else {
          const sq = entry.item as CapturedSqlStatement;
          insertSqlEvent(sq);
          broadcastLiveTrace({
            type: 'SQL_EVENT',
            captureId,
            timestamp: new Date().toISOString(),
            payload: sq,
          });
          if (sq.warnings.length > 0) {
            broadcastLiveTrace({
              type: 'WARNING',
              captureId,
              timestamp: new Date().toISOString(),
              payload: { message: sq.warnings[0], sqlId: sq.sqlId },
            });
          }
        }
      }, 950);
      livePollTimers.set(captureId, timer);
    }

    res.json(session);
  });

  router.post('/capture/:captureId/stop', async (req, res) => {
    const { captureId } = req.params;
    const existing = getCaptureById(captureId);
    if (!existing) {
      res.status(404).json({ error: 'Captura não encontrada.' });
      return;
    }

    const timer = livePollTimers.get(captureId);
    if (timer) {
      clearInterval(timer);
      livePollTimers.delete(captureId);
    }

    setActiveProxyCaptureId(null);
    if (existing.enableTasyNativeTrace) {
      await toggleTasyNativeTrace(false);
    }

    const httpEvents = getCaptureHttpEvents(captureId);
    const sqlEvents = getCaptureSqlEvents(captureId);
    const correlations = correlateHttpAndSql(httpEvents, sqlEvents);

    const trace = await buildCausalTrace({
      title: existing.title,
      captureId,
      context: { CD_ESTABELECIMENTO: 1, CD_PERFIL: 12, CD_CONVENIO: 12, CD_SETOR_ATENDIMENTO: 4 },
    });

    const stoppedAt = new Date().toISOString();
    const updated: CaptureSession = {
      ...existing,
      status: 'STOPPED',
      stoppedAt,
      httpCount: httpEvents.length,
      sqlCount: sqlEvents.length,
      warningCount: trace.summary.warnings.length,
      linkedTraceId: trace.traceId,
    };
    saveCapture(updated);

    broadcastLiveTrace({
      type: 'CAPTURE_STATUS',
      captureId,
      timestamp: stoppedAt,
      payload: updated,
    });

    res.json({ session: updated, correlations, trace });
  });

  router.get('/capture/list', (_req, res) => {
    res.json({ captures: listCaptures() });
  });

  router.get('/capture/:captureId', (req, res) => {
    const session = getCaptureById(req.params.captureId);
    if (!session) {
      res.status(404).json({ error: 'Captura não encontrada.' });
      return;
    }
    const httpEvents = getCaptureHttpEvents(req.params.captureId);
    const sqlEvents = getCaptureSqlEvents(req.params.captureId);
    const correlations = correlateHttpAndSql(httpEvents, sqlEvents);
    res.json({ session, httpEvents, sqlEvents, correlations });
  });

  router.patch('/capture/:captureId/meta', (req, res) => {
    const tags = Array.isArray(req.body?.tags) ? req.body.tags.map(String) : [];
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
    const ok = updateCaptureMeta(req.params.captureId, tags, notes);
    if (!ok) {
      res.status(404).json({ error: 'Captura não encontrada.' });
      return;
    }
    res.json({ ok: true });
  });

  // 6. Inspetor Estático PL/SQL, Busca Global e SQL Details
  router.get('/inspect/objects', (_req, res) => {
    res.json({ objects: listInspectableObjects() });
  });

  router.get('/inspect/object/:owner/:name', async (req, res) => {
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;
    const obj = await inspectPlsqlObject(req.params.owner, req.params.name, type);
    if (!obj) {
      res.status(404).json({ error: 'Objeto PL/SQL não encontrado.' });
      return;
    }
    res.json(obj);
  });

  router.get('/inspect/search-source', async (req, res) => {
    const pattern = typeof req.query.pattern === 'string' ? req.query.pattern : '';
    const objectType = typeof req.query.objectType === 'string' ? req.query.objectType : 'ALL';
    const limit = Number(req.query.limit ?? 100);
    const hits = await searchPlsqlSource(pattern, objectType, Number.isNaN(limit) ? 100 : limit);
    res.json({ hits });
  });

  router.get('/inspect/sql/:sqlId', (req, res) => {
    const captures = listCaptures();
    for (const c of captures) {
      const sqls = getCaptureSqlEvents(c.captureId);
      const found = sqls.find((s) => s.sqlId === req.params.sqlId);
      if (found) {
        res.json(found);
        return;
      }
    }
    res.status(404).json({ error: 'SQL_ID não encontrado nas capturas.' });
  });

  // 7. Parâmetros Hierárquicos
  router.post('/parameters/resolve', (req, res) => {
    const cdFuncao = req.body?.cdFuncao ? Number(req.body.cdFuncao) : undefined;
    const nrSeqParametro = req.body?.nrSeqParametro ? Number(req.body.nrSeqParametro) : undefined;
    const filtro = typeof req.body?.filtro === 'string' ? req.body.filtro : undefined;
    const context = typeof req.body?.context === 'object' && req.body.context ? req.body.context : {};
    const parameters = resolveTasyParameters({ cdFuncao, nrSeqParametro, filtro, context });
    res.json({ parameters });
  });

  router.post('/parameters/compare', (req, res) => {
    const cdFuncao = req.body?.cdFuncao ? Number(req.body.cdFuncao) : undefined;
    const contextA = req.body?.contextA ?? {};
    const contextB = req.body?.contextB ?? {};
    const rows = compareParameterContexts(cdFuncao, contextA, contextB);
    res.json({ rows });
  });

  // 8. Avaliador de Regras
  router.post('/rules/evaluate', (req, res) => {
    const ruleTables = Array.isArray(req.body?.ruleTables) ? req.body.ruleTables.map(String) : undefined;
    const context = typeof req.body?.context === 'object' && req.body.context ? req.body.context : {};
    const targetRecord =
      typeof req.body?.targetRecord === 'object' && req.body.targetRecord ? req.body.targetRecord : undefined;
    const rules = evaluateTasyRules({ ruleTables, context, targetRecord });
    res.json({ rules });
  });

  // 9. Explicador Causal & Diff Engine
  router.post('/explain/build', async (req, res) => {
    const trace = await buildCausalTrace({
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      captureId: typeof req.body?.captureId === 'string' ? req.body.captureId : undefined,
      httpEventId: typeof req.body?.httpEventId === 'string' ? req.body.httpEventId : undefined,
      sqlId: typeof req.body?.sqlId === 'string' ? req.body.sqlId : undefined,
      cdFuncao: req.body?.cdFuncao ? Number(req.body.cdFuncao) : undefined,
      objectName: typeof req.body?.objectName === 'string' ? req.body.objectName : undefined,
      context: typeof req.body?.context === 'object' && req.body.context ? req.body.context : undefined,
      targetRecord:
        typeof req.body?.targetRecord === 'object' && req.body.targetRecord ? req.body.targetRecord : undefined,
    });
    res.json(trace);
  });

  router.get('/explain/list', (_req, res) => {
    res.json({ traces: listCausalTraces() });
  });

  router.get('/explain/:traceId', (req, res) => {
    const trace = getCausalTrace(req.params.traceId);
    if (!trace) {
      res.status(404).json({ error: 'Trace causal não encontrado.' });
      return;
    }
    res.json(trace);
  });

  router.patch('/explain/:traceId/meta', (req, res) => {
    const tags = Array.isArray(req.body?.tags) ? req.body.tags.map(String) : [];
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
    const ok = updateTraceMeta(req.params.traceId, tags, notes);
    if (!ok) {
      res.status(404).json({ error: 'Trace causal não encontrado.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/compare', async (req, res) => {
    const traceIdA = typeof req.body?.traceIdA === 'string' ? req.body.traceIdA : '';
    const traceIdB = typeof req.body?.traceIdB === 'string' ? req.body.traceIdB : '';
    const traceA = getCausalTrace(traceIdA);
    if (!traceA) {
      res.status(404).json({ error: 'Cenário A não encontrado.' });
      return;
    }
    let traceB = traceIdB ? getCausalTrace(traceIdB) : null;
    if (!traceB && req.body?.contextB) {
      traceB = await buildCausalTrace({
        title: 'Cenário B (Simulação de Contexto)',
        cdFuncao: Number(traceA.context.CD_FUNCAO ?? 6001),
        objectName: traceA.plsqlObjects[0]?.objectName,
        context: req.body.contextB,
        persist: false,
      });
    }
    if (!traceB) {
      res.status(404).json({ error: 'Cenário B não encontrado.' });
      return;
    }
    const diff = compareCausalTraces(traceA, traceB);
    res.json(diff);
  });

  // 10. Preview SELECT Seguro (Read-Only Guard estrito)
  router.post('/replay/select-preview', async (req, res) => {
    const sql = typeof req.body?.sql === 'string' ? req.body.sql : '';
    const binds = (typeof req.body?.binds === 'object' && req.body.binds ? req.body.binds : {}) as Record<
      string,
      unknown
    >;

    const check = validateReadOnlySelectSql(sql);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const startMs = Date.now();
    const oracle = getOracleState();
    const limitedSql = `SELECT * FROM (${check.normalized}) WHERE ROWNUM <= 200`;

    if (oracle.mode === 'ORACLE_LIVE') {
      try {
        const liveResult = await withTaggedReadOnlyOracleConnection('SELECT_PREVIEW', 'replay', async (conn) => {
          const result = await conn.execute(limitedSql, binds, { outFormat: 4002 });
          const rows = (result.rows ?? []) as Array<Record<string, unknown>>;
          const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
          return { rows, columns };
        });
        if (liveResult) {
          const payload: SelectPreviewResult = {
            executedSql: limitedSql,
            rowCount: liveResult.rows.length,
            truncatedAt200: liveResult.rows.length >= 200,
            durationMs: Date.now() - startMs,
            columns: liveResult.columns,
            rows: liveResult.rows,
            explainPlan: [
              { id: 0, parentId: null, operation: 'SELECT STATEMENT', cost: 4, cardinality: liveResult.rows.length },
            ],
            mode: 'ORACLE_LIVE',
          };
          res.json(payload);
          return;
        }
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Erro ao executar SELECT no Oracle.',
        });
        return;
      }
    }

    // Authentic HML simulation for preview SELECT
    let rows: Array<Record<string, unknown>> = [
      {
        NR_SEQUENCIA: 402,
        DS_REGRA: 'Convênio UNIMED (12) exige guia principal no Estab 1',
        CD_CONVENIO: 12,
        CD_ESTABELECIMENTO: 1,
        IE_EXIGE_GUIA_AUTORIZACAO: 'S',
        NR_ORDEM: 20,
        IE_SITUACAO: 'A',
      },
      {
        NR_SEQUENCIA: 403,
        DS_REGRA: 'Curinga Geral Convênios Privados',
        CD_CONVENIO: null,
        CD_ESTABELECIMENTO: 1,
        IE_EXIGE_GUIA_AUTORIZACAO: 'N',
        NR_ORDEM: 30,
        IE_SITUACAO: 'A',
      },
    ];
    let plan: SqlPlanStep[] = [
      { id: 0, parentId: null, operation: 'SELECT STATEMENT', cost: 18, cardinality: rows.length },
      {
        id: 1,
        parentId: 0,
        operation: 'TABLE ACCESS',
        options: 'FULL',
        objectName: 'REGRA_CONSISTENCIA_CONTA',
        cost: 18,
        cardinality: rows.length,
        isFullScanAlert: true,
      },
    ];

    if (/W_CTB_RAZAO/i.test(check.normalized)) {
      rows = [];
      plan = [
        { id: 0, parentId: null, operation: 'SELECT STATEMENT', cost: 2, cardinality: 0 },
        { id: 1, parentId: 0, operation: 'TABLE ACCESS', options: 'FULL', objectName: 'W_CTB_RAZAO', cost: 2, cardinality: 0 },
      ];
    } else if (/V_CONTA_PACIENTE_RESUMO|CONTA_PACIENTE/i.test(check.normalized)) {
      rows = [
        {
          NR_INTERNO_CONTA: 441209,
          NR_ATENDIMENTO: 984512,
          CD_CONVENIO: 12,
          CD_SETOR_ATENDIMENTO: 4,
          NR_GUIA_PRINCIPAL: null,
          CD_CID_PRINCIPAL: 'J18.9',
        },
      ];
      plan = [
        { id: 0, parentId: null, operation: 'SELECT STATEMENT', cost: 6, cardinality: 1 },
        { id: 1, parentId: 0, operation: 'NESTED LOOPS', cost: 6, cardinality: 1 },
      ];
    }

    const payload: SelectPreviewResult = {
      executedSql: limitedSql,
      rowCount: rows.length,
      truncatedAt200: false,
      durationMs: Math.max(8, Date.now() - startMs),
      columns: rows.length > 0 ? Object.keys(rows[0]) : ['SEM_REGISTROS'],
      rows,
      explainPlan: plan,
      mode: 'HML_SIMULATED',
    };
    res.json(payload);
  });

  // 11. Exportação (.md, .json, .zip)
  router.get('/export/:traceId', async (req, res) => {
    const trace = getCausalTrace(req.params.traceId);
    if (!trace) {
      res.status(404).json({ error: 'Trace causal não encontrado.' });
      return;
    }
    const format = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'md';
    const safeId = trace.traceId.replace(/[^a-zA-Z0-9_-]/g, '_');

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="debug_tasy_${safeId}.json"`);
      res.send(JSON.stringify(trace, null, 2));
      return;
    }
    if (format === 'zip') {
      await streamTraceZipBundle(trace, res);
      return;
    }

    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="debug_tasy_${safeId}.md"`);
    res.send(renderTraceMarkdown(trace));
  });

  return router;
}
