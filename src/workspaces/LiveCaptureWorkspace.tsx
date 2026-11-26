import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Database,
  Globe,
  Play,
  Send,
  Square,
  Terminal,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CodeViewer } from '../components/CodeViewer';
import { api } from '../lib/api';
import type {
  CapturedHttpEvent,
  CapturedSqlStatement,
  CaptureSession,
  OracleSessionInfo,
} from '../shared/types';

interface LiveCaptureWorkspaceProps {
  captures: CaptureSession[];
  activeCaptureId: string | null;
  recordingCaptureId: string | null;
  httpEvents: CapturedHttpEvent[];
  sqlEvents: CapturedSqlStatement[];
  wsConnected: boolean;
  onSelectCapture: (captureId: string) => void;
  onStartCapture: (cfg: {
    title: string;
    enableProxyCapture: boolean;
    enableTasyNativeTrace: boolean;
    enableDbmsMonitor: boolean;
    oracleTargets: Array<{ sid?: number; serial?: number; username?: string; module?: string }>;
  }) => Promise<void>;
  onStopCapture: () => Promise<void>;
  onExplainEvent: (opts: { captureId: string; httpEventId?: string; sqlId?: string }) => Promise<void>;
  onInspectPlsql: (owner: string, name: string) => void;
}

type TimelineFilter = 'ALL' | 'HTTP' | 'SQL' | 'RULE_BLOCK' | 'WARNING';

type UnifiedTimelineRow =
  | { kind: 'HTTP'; id: string; timestampMs: number; durationMs: number; item: CapturedHttpEvent }
  | { kind: 'SQL'; id: string; timestampMs: number; durationMs: number; item: CapturedSqlStatement };

export function LiveCaptureWorkspace({
  captures,
  activeCaptureId,
  recordingCaptureId,
  httpEvents,
  sqlEvents,
  wsConnected,
  onSelectCapture,
  onStartCapture,
  onStopCapture,
  onExplainEvent,
  onInspectPlsql,
}: LiveCaptureWorkspaceProps) {
  const [title, setTitle] = useState('Fechamento conta convênio 12 · Atendimento 984512');
  const [enableProxy, setEnableProxy] = useState(true);
  const [enableTrace, setEnableTrace] = useState(true);
  const [enableDbmsMonitor, setEnableDbmsMonitor] = useState(false);
  const [oracleSessions, setOracleSessions] = useState<OracleSessionInfo[]>([]);
  const [selectedSid, setSelectedSid] = useState<number>(412);

  const [showRunner, setShowRunner] = useState(false);
  const [runnerPath, setRunnerPath] = useState('/CorSis_FK/performAction');
  const [runnerFeature, setRunnerFeature] = useState('6001');
  const [runnerBody, setRunnerBody] = useState(
    JSON.stringify(
      [
        { tipo: 'String', valor: 'FECHAR_CONTA_PACIENTE' },
        { tipo: 'Object', valor: { nrInternoConta: 441209, nrAtendimento: 984512, cdConvenio: 12 } },
      ],
      null,
      2
    )
  );
  const [runningEndpoint, setRunningEndpoint] = useState(false);

  const [filterType, setFilterType] = useState<TimelineFilter>('ALL');
  const [searchText, setSearchText] = useState('');
  const [minDurationMs, setMinDurationMs] = useState(0);
  const [selectedRow, setSelectedRow] = useState<UnifiedTimelineRow | null>(null);
  const [detailTab, setDetailTab] = useState<'PAYLOAD' | 'SQL_BINDS' | 'PLAN'>('PAYLOAD');
  const [copiedBindsSql, setCopiedBindsSql] = useState(false);

  useEffect(() => {
    api
      .getOracleSessions()
      .then((res) => {
        setOracleSessions(res.sessions);
        if (res.sessions[0]) {
          setSelectedSid(res.sessions[0].sid);
        }
      })
      .catch(() => {});
  }, []);

  const timelineRows = useMemo<UnifiedTimelineRow[]>(() => {
    const merged: UnifiedTimelineRow[] = [
      ...httpEvents.map((item) => ({
        kind: 'HTTP' as const,
        id: item.id,
        timestampMs: item.timestampMs,
        durationMs: item.durationMs,
        item,
      })),
      ...sqlEvents.map((item) => ({
        kind: 'SQL' as const,
        id: item.id,
        timestampMs: item.timestampMs,
        durationMs: item.elapsedTimeMs,
        item,
      })),
    ].sort((a, b) => a.timestampMs - b.timestampMs);

    const q = searchText.trim().toLowerCase();
    return merged.filter((row) => {
      if (row.durationMs < minDurationMs) return false;
      if (filterType === 'HTTP' && row.kind !== 'HTTP') return false;
      if (filterType === 'SQL' && row.kind !== 'SQL') return false;
      if (filterType === 'RULE_BLOCK') {
        if (row.kind !== 'HTTP' || !row.item.isBusinessRuleBlock) return false;
      }
      if (filterType === 'WARNING') {
        if (row.kind === 'HTTP' && !row.item.isBusinessRuleBlock && row.item.statusCode < 400) return false;
        if (row.kind === 'SQL' && row.item.warnings.length === 0) return false;
      }
      if (!q) return true;
      if (row.kind === 'HTTP') {
        return (
          row.item.url.toLowerCase().includes(q) ||
          row.item.serviceName.toLowerCase().includes(q) ||
          (row.item.businessRuleMessage ?? '').toLowerCase().includes(q)
        );
      }
      return (
        row.item.sqlId.toLowerCase().includes(q) ||
        row.item.sqlFulltext.toLowerCase().includes(q) ||
        (row.item.plsqlEntryObject ?? '').toLowerCase().includes(q)
      );
    });
  }, [httpEvents, sqlEvents, filterType, searchText, minDurationMs]);

  useEffect(() => {
    if (timelineRows.length > 0 && (!selectedRow || !timelineRows.some((r) => r.id === selectedRow.id))) {
      setSelectedRow(timelineRows[0]);
      setDetailTab(timelineRows[0].kind === 'HTTP' ? 'PAYLOAD' : 'SQL_BINDS');
    }
  }, [timelineRows, selectedRow]);

  const maxDuration = useMemo(() => Math.max(100, ...timelineRows.map((r) => r.durationMs)), [timelineRows]);

  const handleRunEndpoint = async () => {
    setRunningEndpoint(true);
    try {
      let parsedBody: unknown = [];
      try {
        parsedBody = JSON.parse(runnerBody);
      } catch {
        parsedBody = runnerBody;
      }
      await api.tasyExecute({
        servicePath: runnerPath,
        method: 'POST',
        body: parsedBody,
        activeFeatureCode: runnerFeature,
        captureId: activeCaptureId || undefined,
      });
      if (activeCaptureId) {
        onSelectCapture(activeCaptureId);
      }
    } finally {
      setRunningEndpoint(false);
    }
  };

  const handleCopySqlWithBinds = async (sqlText: string) => {
    await navigator.clipboard.writeText(sqlText).catch(() => {});
    setCopiedBindsSql(true);
    setTimeout(() => setCopiedBindsSql(false), 1400);
  };

  const targetSessionObj = oracleSessions.find((s) => s.sid === selectedSid);

  return (
    <div className="space-y-4">
      {/* Card Compacto de Configuração e Seleção de Captura */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título da sessão de captura..."
              className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] focus:outline-none focus:border-[#2563EB]"
            />
            <select
              value={selectedSid}
              onChange={(e) => setSelectedSid(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] font-mono focus:outline-none focus:border-[#2563EB]"
              title="Sessão Oracle Alvo (V$SESSION)"
            >
              {oracleSessions.map((s) => (
                <option key={s.sid} value={s.sid}>
                  SID {s.sid} · {s.username} · {s.action || s.module}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowRunner((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[var(--bg-elevated)] hover:opacity-90 text-[var(--text-primary)] border border-[var(--border-hairline)] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Terminal className="w-3.5 h-3.5 text-sky-600 dark:text-[#38BDF8]" />
              {showRunner ? 'Ocultar API Runner' : 'API Runner Tasy'}
            </button>
            {recordingCaptureId ? (
              <button
                type="button"
                onClick={onStopCapture}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#EF4444] hover:bg-[#DC2626] text-white rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Parar &amp; Gerar Explicação
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onStartCapture({
                    title,
                    enableProxyCapture: enableProxy,
                    enableTasyNativeTrace: enableTrace,
                    enableDbmsMonitor,
                    oracleTargets: targetSessionObj
                      ? [
                          {
                            sid: targetSessionObj.sid,
                            serial: targetSessionObj.serial,
                            username: targetSessionObj.username,
                            module: targetSessionObj.module,
                          },
                        ]
                      : [],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Nova Captura ao Vivo
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={enableProxy} onChange={(e) => setEnableProxy(e.target.checked)} />
              <span>Proxy HTTP TasyAppServer</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={enableTrace} onChange={(e) => setEnableTrace(e.target.checked)} />
              <span>Trace Nativo Tasy</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={enableDbmsMonitor}
                onChange={(e) => setEnableDbmsMonitor(e.target.checked)}
              />
              <span>DBMS_MONITOR</span>
            </label>
            <span className="text-[var(--text-muted)] font-mono tabular-nums">
              WebSocket: {wsConnected ? 'Conectado' : 'Aguardando captura'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[var(--text-muted)]">Visualizando:</span>
            <select
              value={activeCaptureId ?? ''}
              onChange={(e) => onSelectCapture(e.target.value)}
              className="max-w-[300px] px-2.5 py-1 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] focus:outline-none focus:border-[#2563EB]"
            >
              {captures.map((c) => (
                <option key={c.captureId} value={c.captureId}>
                  {c.title} ({c.httpCount} HTTP · {c.sqlCount} SQL)
                </option>
              ))}
            </select>
          </div>
        </div>

        {showRunner ? (
          <div className="pt-3 border-t border-[var(--border-hairline)] grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-4 space-y-2">
              <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Endpoint /resources/service
              </div>
              <input
                type="text"
                value={runnerPath}
                onChange={(e) => setRunnerPath(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
              />
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={runnerFeature}
                  onChange={(e) => setRunnerFeature(e.target.value)}
                  placeholder="CD_FUNCAO"
                  className="w-28 px-2.5 py-1.5 text-xs font-mono bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  disabled={runningEndpoint}
                  onClick={handleRunEndpoint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0284C7] hover:bg-[#0369A1] text-white rounded transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  {runningEndpoint ? 'Executando...' : 'Disparar no TasyAppServer'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  {
                    label: 'Conta Convênio (Bloqueio)',
                    path: '/CorSis_FK/performAction',
                    feat: '6001',
                    conta: 441209,
                    atend: 984512,
                  },
                  {
                    label: 'Conta SUS (Aprovada)',
                    path: '/CorSis_FK/performAction',
                    feat: '6001',
                    conta: 441299,
                    atend: 984515,
                  },
                  {
                    label: 'Razão GTT (0 linhas)',
                    path: '/LongRunningServidor/getData',
                    feat: '4120',
                    conta: 0,
                    atend: 0,
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setRunnerPath(preset.path);
                      setRunnerFeature(preset.feat);
                      setRunnerBody(
                        JSON.stringify(
                          [
                            {
                              tipo: 'String',
                              valor: preset.feat === '4120' ? 'CTB_GERAR_RAZAO' : 'FECHAR_CONTA_PACIENTE',
                            },
                            { tipo: 'Object', valor: { nrInternoConta: preset.conta, nrAtendimento: preset.atend } },
                          ],
                          null,
                          2
                        )
                      );
                    }}
                    className="px-2 py-1 text-[11px] bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="lg:col-span-8">
              <div className="text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                Payload JSON (Formato Tasy)
              </div>
              <textarea
                rows={4}
                value={runnerBody}
                onChange={(e) => setRunnerBody(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* Waterfall / Timeline Sincronizada */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-1 p-0.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded-md">
            {(
              [
                ['ALL', 'Todos'],
                ['HTTP', 'HTTP Tasy'],
                ['SQL', 'SQL Oracle'],
                ['RULE_BLOCK', 'Bloqueios Regra'],
                ['WARNING', 'Alertas'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilterType(id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  filterType === id
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Filtrar endpoint, SQL_ID, tabela..."
              className="w-56 px-2.5 py-1 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] placeholder-[var(--text-muted)]"
            />
            <select
              value={minDurationMs}
              onChange={(e) => setMinDurationMs(Number(e.target.value))}
              className="px-2 py-1 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] font-mono"
            >
              <option value={0}>Qualquer duração</option>
              <option value={30}>&gt; 30ms</option>
              <option value={100}>&gt; 100ms</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-64">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)]">
              <tr>
                <th className="px-3 py-2 font-medium">Origem</th>
                <th className="px-3 py-2 font-medium">Alvo (Endpoint / SQL_ID)</th>
                <th className="px-3 py-2 font-medium">Função / Objeto</th>
                <th className="px-3 py-2 font-medium text-right">Status / Linhas</th>
                <th className="px-3 py-2 font-medium">Waterfall</th>
                <th className="px-3 py-2 font-medium text-right">Duração</th>
                <th className="px-3 py-2 font-medium text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {timelineRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-muted)]">
                    Nenhum evento capturado para os filtros atuais. Dispare uma chamada ou inicie uma captura.
                  </td>
                </tr>
              ) : (
                timelineRows.map((row) => {
                  const isSelected = selectedRow?.id === row.id;
                  const pct = Math.max(4, Math.min(100, Math.round((row.durationMs / maxDuration) * 100)));

                  if (row.kind === 'HTTP') {
                    const h = row.item;
                    return (
                      <tr
                        key={row.id}
                        onClick={() => {
                          setSelectedRow(row);
                          setDetailTab('PAYLOAD');
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#2563EB]/12' : 'hover:bg-[var(--bg-elevated)]/60'
                        }`}
                      >
                        <td className="px-3 py-2 whitespace-nowrap font-mono text-blue-700 dark:text-[#60A5FA]">
                          <span className="inline-flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5" />
                            HTTP {h.method}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-[var(--text-primary)] max-w-[260px] truncate">
                          {h.serviceName}/{h.methodName}
                        </td>
                        <td className="px-3 py-2 text-[var(--text-secondary)] font-mono tabular-nums">
                          F-{h.activeFeatureCode ?? '-'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          <span
                            className={
                              h.isBusinessRuleBlock || h.statusCode >= 400
                                ? 'text-red-700 dark:text-[#F87171] font-semibold'
                                : h.isLongRunning
                                  ? 'text-amber-700 dark:text-[#FBBF24]'
                                  : 'text-emerald-700 dark:text-[#34D399]'
                            }
                          >
                            {h.isBusinessRuleBlock ? `${h.statusCode} BLOQUEIO` : h.statusCode}
                          </span>
                        </td>
                        <td className="px-3 py-2 w-36">
                          <div className="h-2 bg-[var(--bg-inset)] rounded overflow-hidden">
                            <div
                              className={`h-full ${h.isBusinessRuleBlock ? 'bg-[#EF4444]' : 'bg-[#2563EB]'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[var(--text-secondary)] tabular-nums">
                          {h.durationMs}ms
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onExplainEvent({ captureId: h.captureId, httpEventId: h.id });
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-[#38BDF8] hover:underline whitespace-nowrap"
                          >
                            Explicar <ArrowRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  }

                  const s = row.item;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setSelectedRow(row);
                        setDetailTab('SQL_BINDS');
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#06B6D4]/12' : 'hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <td className="px-3 py-2 whitespace-nowrap font-mono text-cyan-700 dark:text-[#22D3EE]">
                        <span className="inline-flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5" />
                          ORACLE SQL
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[var(--text-primary)] max-w-[260px] truncate">
                        {s.sqlId} · {s.sqlFulltext}
                      </td>
                      <td className="px-3 py-2 text-violet-700 dark:text-[#A78BFA] font-mono truncate max-w-[180px]">
                        {s.plsqlEntryObject ?? s.parsingSchemaName}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        <span
                          className={
                            s.warnings.length > 0
                              ? 'text-amber-700 dark:text-[#FBBF24]'
                              : 'text-[var(--text-secondary)]'
                          }
                        >
                          {s.rowsProcessed} lin.
                        </span>
                      </td>
                      <td className="px-3 py-2 w-36">
                        <div className="h-2 bg-[var(--bg-inset)] rounded overflow-hidden">
                          <div
                            className={`h-full ${s.warnings.length > 0 ? 'bg-[#F59E0B]' : 'bg-[#06B6D4]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[var(--text-secondary)] tabular-nums">
                        {s.elapsedTimeMs}ms
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onExplainEvent({ captureId: s.captureId, sqlId: s.sqlId });
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-[#38BDF8] hover:underline whitespace-nowrap"
                        >
                          Explicar <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inspetor do Evento Selecionado */}
      {selectedRow ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono font-semibold text-[var(--text-primary)]">
                {selectedRow.kind === 'HTTP'
                  ? `${selectedRow.item.method} ${selectedRow.item.url}`
                  : `SQL_ID ${selectedRow.item.sqlId} · ${selectedRow.item.plsqlEntryObject ?? 'TASY'}`}
              </span>
              {selectedRow.kind === 'HTTP' && selectedRow.item.isBusinessRuleBlock ? (
                <span className="inline-flex items-center gap-1 text-red-700 dark:text-[#F87171] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Bloqueio por Regra de Negócio ({selectedRow.item.businessRuleCode})
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {selectedRow.kind === 'SQL' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleCopySqlWithBinds(selectedRow.item.sqlWithBinds)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-[var(--bg-surface)] hover:bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] whitespace-nowrap"
                  >
                    {copiedBindsSql ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#10B981]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedBindsSql ? 'SQL copiado' : 'Copiar SQL com Binds'}
                  </button>
                  {selectedRow.item.plsqlEntryObject ? (
                    <button
                      type="button"
                      onClick={() => {
                        const [owner, name] = selectedRow.item.plsqlEntryObject!.split('.');
                        onInspectPlsql(owner || 'TASY', name || selectedRow.item.plsqlEntryObject!);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded whitespace-nowrap"
                    >
                      Abrir Código PL/SQL
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>

          {selectedRow.kind === 'HTTP' ? (
            <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="space-y-2">
                <div className="font-semibold text-[var(--text-secondary)]">
                  Headers &amp; Parâmetros Tasy Decodificados
                </div>
                <pre className="p-3 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded font-mono text-[11px] text-[var(--text-primary)] overflow-auto max-h-56">
                  {JSON.stringify(
                    {
                      headers: selectedRow.item.requestHeaders,
                      parsedTasyParams: selectedRow.item.parsedTasyParams ?? selectedRow.item.requestBody,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
              <div className="space-y-2">
                <div className="font-semibold text-[var(--text-secondary)]">
                  Resposta TasyAppServer · SQLs Correlacionados (Score {selectedRow.item.correlationScore}%)
                </div>
                <pre className="p-3 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded font-mono text-[11px] text-[var(--text-primary)] overflow-auto max-h-56">
                  {JSON.stringify(selectedRow.item.responseBody, null, 2)}
                </pre>
              </div>
            </div>
          ) : (
            <div className="p-4 space-y-3">
              <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-2">
                <button
                  type="button"
                  onClick={() => setDetailTab('SQL_BINDS')}
                  className={`px-3 py-1 text-xs font-medium rounded ${
                    detailTab === 'SQL_BINDS'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  SQL Completo &amp; Bind Variables ({selectedRow.item.binds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('PLAN')}
                  className={`px-3 py-1 text-xs font-medium rounded ${
                    detailTab === 'PLAN'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Explain Plan ({selectedRow.item.plan.length} passos)
                </button>
              </div>

              {detailTab === 'SQL_BINDS' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-7">
                    <CodeViewer
                      lines={[selectedRow.item.sqlWithBinds]}
                      title="SQL reconstruído com Binds (V$SQL + V$SQL_BIND_CAPTURE)"
                      maxHeightClass="max-h-52"
                    />
                  </div>
                  <div className="lg:col-span-5 border border-[var(--border-hairline)] rounded-lg overflow-hidden bg-[var(--bg-inset)]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)]">
                        <tr>
                          <th className="px-3 py-2">Bind</th>
                          <th className="px-3 py-2">Tipo</th>
                          <th className="px-3 py-2">Valor Real</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)] font-mono">
                        {selectedRow.item.binds.map((b) => (
                          <tr key={b.name}>
                            <td className="px-3 py-1.5 text-sky-700 dark:text-[#38BDF8]">{b.name}</td>
                            <td className="px-3 py-1.5 text-[var(--text-muted)]">{b.datatypeString}</td>
                            <td className="px-3 py-1.5 text-emerald-700 dark:text-[#34D399]">{b.valueString}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="border border-[var(--border-hairline)] rounded-lg overflow-hidden bg-[var(--bg-inset)]">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)]">
                      <tr>
                        <th className="px-3 py-2">ID</th>
                        <th className="px-3 py-2">Operação</th>
                        <th className="px-3 py-2">Objeto</th>
                        <th className="px-3 py-2 text-right">Custo</th>
                        <th className="px-3 py-2 text-right">Linhas Est.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {selectedRow.item.plan.map((step) => (
                        <tr key={step.id} className={step.isFullScanAlert ? 'bg-amber-500/10' : ''}>
                          <td className="px-3 py-1.5 text-[var(--text-muted)] tabular-nums">{step.id}</td>
                          <td className="px-3 py-1.5 text-[var(--text-primary)]">
                            {step.operation} {step.options ?? ''}
                            {step.isFullScanAlert ? (
                              <span className="ml-2 text-amber-700 dark:text-[#FBBF24] text-[11px]">· FULL SCAN</span>
                            ) : null}
                          </td>
                          <td className="px-3 py-1.5 text-sky-700 dark:text-[#38BDF8]">{step.objectName ?? '-'}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-[var(--text-secondary)]">
                            {step.cost}
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-[var(--text-secondary)]">
                            {step.cardinality}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
