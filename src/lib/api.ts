import { useEffect, useRef, useState } from 'react';
import type {
  AnalyzedPlsqlObject,
  CapabilityMatrix,
  CaptureSession,
  CapturedHttpEvent,
  CapturedSqlStatement,
  CatalogObject,
  CatalogSummary,
  CausalDiff,
  CausalTrace,
  HealthStatus,
  LiveTraceMessage,
  OracleSessionInfo,
  ParameterResolution,
  RuleEvaluation,
  RuntimeMode,
  SelectPreviewResult,
  SourceSearchHit,
} from '../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!resp.ok) {
    const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Erro HTTP ${resp.status}`);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  getHealth: () => requestJson<HealthStatus>('/api/health'),
  getCapabilities: () =>
    requestJson<{ mode: RuntimeMode; capabilities: CapabilityMatrix; message: string }>('/api/capabilities'),

  getCatalogSummary: () => requestJson<CatalogSummary>('/api/catalog/summary'),
  refreshCatalog: (owner = 'TASY') =>
    requestJson<CatalogSummary>('/api/catalog/refresh', {
      method: 'POST',
      body: JSON.stringify({ owner }),
    }),
  searchCatalog: (q: string, type = 'ALL') =>
    requestJson<{ items: CatalogObject[] }>(
      `/api/catalog/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}`
    ),
  getCatalogObject: (owner: string, name: string) =>
    requestJson<CatalogObject>(`/api/catalog/table/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`),

  tasyLogin: (payload: { username?: string; password?: string; cdEstabelecimento?: number; cdPerfil?: number }) =>
    requestJson('/api/tasy/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  tasyLogout: () => requestJson('/api/tasy/auth/logout', { method: 'POST' }),
  tasyToggleTrace: (active: boolean) =>
    requestJson<{ traceActive: boolean }>('/api/tasy/trace/toggle', {
      method: 'POST',
      body: JSON.stringify({ active }),
    }),
  tasyExecute: (payload: {
    servicePath: string;
    method?: string;
    body?: unknown;
    activeFeatureCode?: string;
    captureId?: string;
  }) =>
    requestJson<{ httpEvent: CapturedHttpEvent; correlatedSqls: CapturedSqlStatement[] }>('/api/tasy/execute', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getOracleSessions: (filter = '') =>
    requestJson<{ sessions: OracleSessionInfo[]; mode: RuntimeMode }>(
      `/api/oracle/sessions?filter=${encodeURIComponent(filter)}`
    ),

  startCapture: (payload: {
    title: string;
    enableProxyCapture: boolean;
    enableTasyNativeTrace: boolean;
    enableDbmsMonitor: boolean;
    pollingIntervalMs: number;
    oracleTargets: Array<{ sid?: number; serial?: number; username?: string; machine?: string; module?: string }>;
  }) => requestJson<CaptureSession>('/api/capture/start', { method: 'POST', body: JSON.stringify(payload) }),

  stopCapture: (captureId: string) =>
    requestJson<{ session: CaptureSession; trace: CausalTrace }>(
      `/api/capture/${encodeURIComponent(captureId)}/stop`,
      { method: 'POST' }
    ),

  listCaptures: () => requestJson<{ captures: CaptureSession[] }>('/api/capture/list'),
  getCaptureDetail: (captureId: string) =>
    requestJson<{
      session: CaptureSession;
      httpEvents: CapturedHttpEvent[];
      sqlEvents: CapturedSqlStatement[];
    }>(`/api/capture/${encodeURIComponent(captureId)}`),
  updateCaptureMeta: (captureId: string, tags: string[], notes: string) =>
    requestJson<{ ok: boolean }>(`/api/capture/${encodeURIComponent(captureId)}/meta`, {
      method: 'PATCH',
      body: JSON.stringify({ tags, notes }),
    }),

  listInspectableObjects: () =>
    requestJson<{ objects: Array<{ owner: string; objectName: string; objectType: string; cdFuncao?: number }> }>(
      '/api/inspect/objects'
    ),
  inspectObject: (owner: string, name: string, type?: string) =>
    requestJson<AnalyzedPlsqlObject>(
      `/api/inspect/object/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${
        type ? `?type=${encodeURIComponent(type)}` : ''
      }`
    ),
  searchSource: (pattern: string, objectType = 'ALL') =>
    requestJson<{ hits: SourceSearchHit[] }>(
      `/api/inspect/search-source?pattern=${encodeURIComponent(pattern)}&objectType=${encodeURIComponent(objectType)}`
    ),

  resolveParameters: (payload: {
    cdFuncao?: number;
    nrSeqParametro?: number;
    filtro?: string;
    context?: Record<string, unknown>;
  }) =>
    requestJson<{ parameters: ParameterResolution[] }>('/api/parameters/resolve', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  compareParameters: (payload: {
    cdFuncao?: number;
    contextA: Record<string, unknown>;
    contextB: Record<string, unknown>;
  }) =>
    requestJson<{
      rows: Array<{
        nrSequencia: number;
        cdParametro: string;
        cdFuncao: number;
        dsParametro: string;
        resA: ParameterResolution;
        resB: ParameterResolution;
        diverges: boolean;
      }>;
    }>('/api/parameters/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  evaluateRules: (payload: {
    ruleTables?: string[];
    context: Record<string, unknown>;
    targetRecord?: Record<string, unknown>;
  }) =>
    requestJson<{ rules: RuleEvaluation[] }>('/api/rules/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  buildCausalTrace: (payload: {
    title?: string;
    captureId?: string;
    httpEventId?: string;
    sqlId?: string;
    cdFuncao?: number;
    objectName?: string;
    context?: Record<string, unknown>;
    targetRecord?: Record<string, unknown>;
  }) => requestJson<CausalTrace>('/api/explain/build', { method: 'POST', body: JSON.stringify(payload) }),

  listTraces: () => requestJson<{ traces: CausalTrace[] }>('/api/explain/list'),
  getTrace: (traceId: string) => requestJson<CausalTrace>(`/api/explain/${encodeURIComponent(traceId)}`),
  updateTraceMeta: (traceId: string, tags: string[], notes: string) =>
    requestJson<{ ok: boolean }>(`/api/explain/${encodeURIComponent(traceId)}/meta`, {
      method: 'PATCH',
      body: JSON.stringify({ tags, notes }),
    }),

  compareTraces: (payload: { traceIdA: string; traceIdB?: string; contextB?: Record<string, unknown> }) =>
    requestJson<CausalDiff>('/api/compare', { method: 'POST', body: JSON.stringify(payload) }),

  runSelectPreview: (sql: string, binds: Record<string, unknown> = {}) =>
    requestJson<SelectPreviewResult>('/api/replay/select-preview', {
      method: 'POST',
      body: JSON.stringify({ sql, binds }),
    }),
};

export function useLiveTraceSocket(
  captureId: string | null,
  onMessage: (msg: LiveTraceMessage) => void
): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const callbackRef = useRef(onMessage);
  callbackRef.current = onMessage;

  useEffect(() => {
    if (!captureId) {
      setConnected(false);
      return;
    }

    let cancelled = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws/live-trace?captureId=${encodeURIComponent(captureId)}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        if (!cancelled) setConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as LiveTraceMessage;
          callbackRef.current(parsed);
        } catch {
          // Ignore malformed WS payloads
        }
      };

      ws.onclose = () => {
        if (!cancelled) {
          setConnected(false);
          retryTimer = setTimeout(connect, 1800);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (ws) ws.close();
    };
  }, [captureId]);

  return { connected };
}
