import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CaptureSession,
  CapturedHttpEvent,
  CapturedSqlStatement,
  CatalogObject,
  CausalTrace,
} from '../../src/shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_DIR, 'debug_tasy_heal.sqlite');

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (dbInstance) {
    return dbInstance;
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS captures (
      capture_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      stopped_at TEXT,
      config_json TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      linked_trace_id TEXT
    );

    CREATE TABLE IF NOT EXISTS http_events (
      id TEXT PRIMARY KEY,
      capture_id TEXT NOT NULL,
      timestamp_ms INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      FOREIGN KEY (capture_id) REFERENCES captures(capture_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sql_events (
      id TEXT PRIMARY KEY,
      capture_id TEXT NOT NULL,
      sql_id TEXT NOT NULL,
      timestamp_ms INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      FOREIGN KEY (capture_id) REFERENCES captures(capture_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS causal_traces (
      trace_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      mode TEXT NOT NULL,
      capture_id TEXT,
      outcome_type TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS catalog_cache (
      object_key TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      object_name TEXT NOT NULL,
      object_type TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

export function saveCapture(session: CaptureSession): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO captures (capture_id, title, status, started_at, stopped_at, config_json, tags_json, notes, linked_trace_id)
    VALUES (@capture_id, @title, @status, @started_at, @stopped_at, @config_json, @tags_json, @notes, @linked_trace_id)
    ON CONFLICT(capture_id) DO UPDATE SET
      title = excluded.title,
      status = excluded.status,
      stopped_at = excluded.stopped_at,
      config_json = excluded.config_json,
      tags_json = excluded.tags_json,
      notes = excluded.notes,
      linked_trace_id = excluded.linked_trace_id
  `);
  stmt.run({
    capture_id: session.captureId,
    title: session.title,
    status: session.status,
    started_at: session.startedAt,
    stopped_at: session.stoppedAt ?? null,
    config_json: JSON.stringify({
      enableProxyCapture: session.enableProxyCapture,
      enableTasyNativeTrace: session.enableTasyNativeTrace,
      enableDbmsMonitor: session.enableDbmsMonitor,
      pollingIntervalMs: session.pollingIntervalMs,
      oracleTargets: session.oracleTargets,
    }),
    tags_json: JSON.stringify(session.tags ?? []),
    notes: session.notes ?? '',
    linked_trace_id: session.linkedTraceId ?? null,
  });
}

export function updateCaptureMeta(captureId: string, tags: string[], notes: string): boolean {
  const db = getDb();
  const res = db
    .prepare('UPDATE captures SET tags_json = ?, notes = ? WHERE capture_id = ?')
    .run(JSON.stringify(tags), notes, captureId);
  return res.changes > 0;
}

export function insertHttpEvent(event: CapturedHttpEvent): void {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO http_events (id, capture_id, timestamp_ms, payload_json) VALUES (?, ?, ?, ?)`
  ).run(event.id, event.captureId, event.timestampMs, JSON.stringify(event));
}

export function insertSqlEvent(event: CapturedSqlStatement): void {
  const db = getDb();
  db.prepare(
    `INSERT OR REPLACE INTO sql_events (id, capture_id, sql_id, timestamp_ms, payload_json) VALUES (?, ?, ?, ?, ?)`
  ).run(event.id, event.captureId, event.sqlId, event.timestampMs, JSON.stringify(event));
}

export function listCaptures(): CaptureSession[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM captures ORDER BY started_at DESC').all() as Array<{
    capture_id: string;
    title: string;
    status: 'RECORDING' | 'STOPPED';
    started_at: string;
    stopped_at: string | null;
    config_json: string;
    tags_json: string;
    notes: string;
    linked_trace_id: string | null;
  }>;

  const countHttp = db.prepare('SELECT COUNT(*) as c FROM http_events WHERE capture_id = ?');
  const countSql = db.prepare('SELECT COUNT(*) as c FROM sql_events WHERE capture_id = ?');

  return rows.map((row) => {
    const cfg = JSON.parse(row.config_json) as {
      enableProxyCapture: boolean;
      enableTasyNativeTrace: boolean;
      enableDbmsMonitor: boolean;
      pollingIntervalMs: number;
      oracleTargets: CaptureSession['oracleTargets'];
    };
    const httpRow = countHttp.get(row.capture_id) as { c: number };
    const sqlRow = countSql.get(row.capture_id) as { c: number };
    const events = getCaptureHttpEvents(row.capture_id);
    const sqls = getCaptureSqlEvents(row.capture_id);
    const warningCount =
      events.filter((e) => e.isBusinessRuleBlock || e.statusCode >= 400).length +
      sqls.reduce((acc, s) => acc + s.warnings.length, 0);

    return {
      captureId: row.capture_id,
      title: row.title,
      status: row.status,
      startedAt: row.started_at,
      stoppedAt: row.stopped_at ?? undefined,
      enableProxyCapture: cfg.enableProxyCapture,
      enableTasyNativeTrace: cfg.enableTasyNativeTrace,
      enableDbmsMonitor: cfg.enableDbmsMonitor,
      pollingIntervalMs: cfg.pollingIntervalMs,
      oracleTargets: cfg.oracleTargets ?? [],
      tags: JSON.parse(row.tags_json || '[]') as string[],
      notes: row.notes || '',
      httpCount: httpRow.c,
      sqlCount: sqlRow.c,
      warningCount,
      linkedTraceId: row.linked_trace_id ?? undefined,
    };
  });
}

export function getCaptureById(captureId: string): CaptureSession | null {
  const all = listCaptures();
  return all.find((c) => c.captureId === captureId) ?? null;
}

export function getCaptureHttpEvents(captureId: string): CapturedHttpEvent[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT payload_json FROM http_events WHERE capture_id = ? ORDER BY timestamp_ms ASC')
    .all(captureId) as Array<{ payload_json: string }>;
  return rows.map((r) => JSON.parse(r.payload_json) as CapturedHttpEvent);
}

export function getCaptureSqlEvents(captureId: string): CapturedSqlStatement[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT payload_json FROM sql_events WHERE capture_id = ? ORDER BY timestamp_ms ASC')
    .all(captureId) as Array<{ payload_json: string }>;
  return rows.map((r) => JSON.parse(r.payload_json) as CapturedSqlStatement);
}

export function saveCausalTrace(trace: CausalTrace): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO causal_traces (trace_id, title, created_at, mode, capture_id, outcome_type, tags_json, notes, payload_json)
    VALUES (@trace_id, @title, @created_at, @mode, @capture_id, @outcome_type, @tags_json, @notes, @payload_json)
    ON CONFLICT(trace_id) DO UPDATE SET
      title = excluded.title,
      outcome_type = excluded.outcome_type,
      tags_json = excluded.tags_json,
      notes = excluded.notes,
      payload_json = excluded.payload_json
  `).run({
    trace_id: trace.traceId,
    title: trace.title,
    created_at: trace.createdAt,
    mode: trace.mode,
    capture_id: trace.captureId ?? null,
    outcome_type: trace.summary.outcomeType,
    tags_json: JSON.stringify(trace.tags ?? []),
    notes: trace.notes ?? '',
    payload_json: JSON.stringify(trace),
  });
}

export function getCausalTrace(traceId: string): CausalTrace | null {
  const db = getDb();
  const row = db.prepare('SELECT payload_json, tags_json, notes FROM causal_traces WHERE trace_id = ?').get(traceId) as
    | { payload_json: string; tags_json: string; notes: string }
    | undefined;
  if (!row) {
    return null;
  }
  const trace = JSON.parse(row.payload_json) as CausalTrace;
  trace.tags = JSON.parse(row.tags_json || '[]') as string[];
  trace.notes = row.notes || '';
  return trace;
}

export function listCausalTraces(): CausalTrace[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT payload_json, tags_json, notes FROM causal_traces ORDER BY created_at DESC')
    .all() as Array<{ payload_json: string; tags_json: string; notes: string }>;
  return rows.map((row) => {
    const trace = JSON.parse(row.payload_json) as CausalTrace;
    trace.tags = JSON.parse(row.tags_json || '[]') as string[];
    trace.notes = row.notes || '';
    return trace;
  });
}

export function updateTraceMeta(traceId: string, tags: string[], notes: string): boolean {
  const db = getDb();
  const res = db
    .prepare('UPDATE causal_traces SET tags_json = ?, notes = ? WHERE trace_id = ?')
    .run(JSON.stringify(tags), notes, traceId);
  return res.changes > 0;
}

export function replaceCatalogCache(objects: CatalogObject[]): void {
  const db = getDb();
  const now = new Date().toISOString();
  const clear = db.prepare('DELETE FROM catalog_cache');
  const insert = db.prepare(`
    INSERT INTO catalog_cache (object_key, owner, object_name, object_type, category, status, payload_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction((items: CatalogObject[]) => {
    clear.run();
    for (const item of items) {
      insert.run(
        `${item.owner}.${item.objectName}.${item.objectType}`,
        item.owner,
        item.objectName,
        item.objectType,
        item.category,
        item.status,
        JSON.stringify(item),
        now
      );
    }
  });
  tx(objects);
}

export function getCatalogCache(): { objects: CatalogObject[]; updatedAt: string } {
  const db = getDb();
  const rows = db
    .prepare('SELECT payload_json, updated_at FROM catalog_cache ORDER BY object_name ASC')
    .all() as Array<{ payload_json: string; updated_at: string }>;
  return {
    objects: rows.map((r) => JSON.parse(r.payload_json) as CatalogObject),
    updatedAt: rows[0]?.updated_at ?? new Date().toISOString(),
  };
}

export function getStorageCounts(): { savedCaptures: number; savedTraces: number; catalogObjects: number } {
  const db = getDb();
  const c1 = db.prepare('SELECT COUNT(*) as c FROM captures').get() as { c: number };
  const c2 = db.prepare('SELECT COUNT(*) as c FROM causal_traces').get() as { c: number };
  const c3 = db.prepare('SELECT COUNT(*) as c FROM catalog_cache').get() as { c: number };
  return {
    savedCaptures: c1.c,
    savedTraces: c2.c,
    catalogObjects: c3.c,
  };
}
