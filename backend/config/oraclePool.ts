import fs from 'node:fs';
import { createRequire } from 'node:module';
import type { CapabilityMatrix, RuntimeMode } from '../../src/shared/types.js';
import { env, getMaskedConnectString, INSTANT_CLIENT_CANDIDATES } from './env.js';

const require = createRequire(import.meta.url);

export const DEBUGGER_MODULE_TAG = 'DEBUG_TASY_HML';

interface OraclePoolState {
  mode: RuntimeMode;
  thickMode: boolean;
  connected: boolean;
  latencyMs: number;
  message: string;
  capabilities: CapabilityMatrix;
  pool: unknown | null;
}

const DEFAULT_HML_CAPABILITIES: CapabilityMatrix = {
  allTables: true,
  allViews: true,
  allObjects: true,
  allSource: true,
  allDependencies: true,
  allArguments: true,
  allTriggers: true,
  allConstraints: true,
  vSession: true,
  vSql: true,
  vSqlBindCapture: true,
  vSqlPlan: true,
  vOpenCursor: true,
  vActiveSessionHistory: false,
  dbmsMonitor: false,
  explainPlan: true,
};

const state: OraclePoolState = {
  mode: 'HML_SIMULATED',
  thickMode: false,
  connected: false,
  latencyMs: 4,
  message: 'Ambiente HML simulado ativo (configure DB_HOST, DB_USER e DB_PASSWORD para Oracle Thick Mode real).',
  capabilities: { ...DEFAULT_HML_CAPABILITIES },
  pool: null,
};

function findInstantClientDir(): string | null {
  for (const dir of INSTANT_CLIENT_CANDIDATES) {
    try {
      if (dir && fs.existsSync(dir)) {
        return dir;
      }
    } catch {
      // Ignore permission or missing paths
    }
  }
  return null;
}

export async function initOraclePool(): Promise<OraclePoolState> {
  if (!env.DB_HOST || !env.DB_USER || !env.DB_PASSWORD) {
    state.mode = 'HML_SIMULATED';
    state.thickMode = false;
    state.connected = false;
    state.latencyMs = 3;
    state.message =
      'Oracle HML em modo simulado no preview (variáveis DB_HOST/DB_USER/DB_PASSWORD não configuradas).';
    state.capabilities = { ...DEFAULT_HML_CAPABILITIES };
    return state;
  }

  try {
    const oracledb = require('oracledb');
    const libDir = findInstantClientDir();
    if (libDir) {
      try {
        oracledb.initOracleClient({ libDir });
        state.thickMode = true;
      } catch {
        // Already initialized or unsupported architecture
      }
    }

    const connectString = `${env.DB_HOST}:${env.DB_PORT}/${env.DB_SERVICE}`;
    const start = Date.now();
    const pool = await oracledb.createPool({
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      connectString,
      poolMin: 1,
      poolMax: 4,
      poolIncrement: 1,
    });

    const conn = await pool.getConnection();
    try {
      await conn.execute(
        `BEGIN
           DBMS_APPLICATION_INFO.SET_MODULE(:moduleName, :actionName);
         END;`,
        { moduleName: DEBUGGER_MODULE_TAG, actionName: 'CAPABILITY_PROBE' }
      );
      await conn.execute('SELECT 1 FROM DUAL');
      state.latencyMs = Date.now() - start;
      state.connected = true;
      state.mode = 'ORACLE_LIVE';
      state.pool = pool;
      state.message = `Conectado ao Oracle ${getMaskedConnectString()} (${state.thickMode ? 'Thick' : 'Thin'}).`;
      state.capabilities = await runCapabilityProbe(conn);
    } finally {
      await conn.close();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha na conexão Oracle';
    state.mode = env.ALLOW_HML_SIMULATION ? 'HML_SIMULATED' : 'ORACLE_LIVE';
    state.connected = false;
    state.pool = null;
    state.latencyMs = 0;
    state.message = env.ALLOW_HML_SIMULATION
      ? `Oracle indisponível (${msg}). Fallback HML simulado ativado.`
      : `Oracle indisponível: ${msg}`;
    state.capabilities = { ...DEFAULT_HML_CAPABILITIES };
  }

  return state;
}

async function probeView(conn: { execute: (sql: string) => Promise<unknown> }, viewName: string): Promise<boolean> {
  try {
    await conn.execute(`SELECT 1 FROM ${viewName} WHERE ROWNUM = 1`);
    return true;
  } catch {
    return false;
  }
}

async function runCapabilityProbe(conn: { execute: (sql: string) => Promise<unknown> }): Promise<CapabilityMatrix> {
  return {
    allTables: await probeView(conn, 'ALL_TABLES'),
    allViews: await probeView(conn, 'ALL_VIEWS'),
    allObjects: await probeView(conn, 'ALL_OBJECTS'),
    allSource: await probeView(conn, 'ALL_SOURCE'),
    allDependencies: await probeView(conn, 'ALL_DEPENDENCIES'),
    allArguments: await probeView(conn, 'ALL_ARGUMENTS'),
    allTriggers: await probeView(conn, 'ALL_TRIGGERS'),
    allConstraints: await probeView(conn, 'ALL_CONSTRAINTS'),
    vSession: await probeView(conn, 'V$SESSION'),
    vSql: await probeView(conn, 'V$SQL'),
    vSqlBindCapture: await probeView(conn, 'V$SQL_BIND_CAPTURE'),
    vSqlPlan: await probeView(conn, 'V$SQL_PLAN'),
    vOpenCursor: await probeView(conn, 'V$OPEN_CURSOR'),
    vActiveSessionHistory: await probeView(conn, 'V$ACTIVE_SESSION_HISTORY'),
    dbmsMonitor: false,
    explainPlan: true,
  };
}

export function getOracleState(): Omit<OraclePoolState, 'pool'> {
  return {
    mode: state.mode,
    thickMode: state.thickMode,
    connected: state.connected,
    latencyMs: state.latencyMs,
    message: state.message,
    capabilities: state.capabilities,
  };
}

export async function withTaggedReadOnlyOracleConnection<T>(
  actionName: string,
  sessionId: string,
  fn: (conn: {
    execute: (sql: string, binds?: Record<string, unknown>, options?: Record<string, unknown>) => Promise<{ rows?: unknown[] }>;
  }) => Promise<T>
): Promise<T | null> {
  if (state.mode !== 'ORACLE_LIVE' || !state.pool) {
    return null;
  }
  const pool = state.pool as {
    getConnection: () => Promise<{
      execute: (sql: string, binds?: Record<string, unknown>, options?: Record<string, unknown>) => Promise<{ rows?: unknown[] }>;
      rollback: () => Promise<void>;
      close: () => Promise<void>;
    }>;
  };
  const conn = await pool.getConnection();
  try {
    await conn.execute(
      `BEGIN
         DBMS_APPLICATION_INFO.SET_MODULE(:moduleName, :actionName);
         DBMS_APPLICATION_INFO.SET_CLIENT_INFO(:clientInfo);
       END;`,
      { moduleName: DEBUGGER_MODULE_TAG, actionName: actionName.slice(0, 32), clientInfo: sessionId.slice(0, 64) }
    );
    return await fn(conn);
  } finally {
    try {
      await conn.rollback();
    } catch {
      // Ignore rollback errors on read-only sessions
    }
    await conn.close();
  }
}
