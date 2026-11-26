import { X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { CommandPaletteModal, type WorkspaceId } from './components/CommandPaletteModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { api, useLiveTraceSocket } from './lib/api';
import type {
  CapturedHttpEvent,
  CapturedSqlStatement,
  CaptureSession,
  CatalogObject,
  CausalTrace,
  HealthStatus,
  LiveTraceMessage,
} from './shared/types';
import { CatalogWorkspace } from './workspaces/CatalogWorkspace';
import { CausalExplainerWorkspace } from './workspaces/CausalExplainerWorkspace';
import { DiffWorkspace } from './workspaces/DiffWorkspace';
import { LiveCaptureWorkspace } from './workspaces/LiveCaptureWorkspace';
import { ParametersWorkspace } from './workspaces/ParametersWorkspace';
import { PlsqlInspectorWorkspace } from './workspaces/PlsqlInspectorWorkspace';
import { SessionsWorkspace } from './workspaces/SessionsWorkspace';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem('debug_tasy_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    try {
      window.localStorage.setItem('debug_tasy_theme', theme);
    } catch {
      // Ignore storage restrictions
    }
  }, [theme]);

  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceId>('explainer');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [captures, setCaptures] = useState<CaptureSession[]>([]);
  const [traces, setTraces] = useState<CausalTrace[]>([]);
  const [catalogObjects, setCatalogObjects] = useState<CatalogObject[]>([]);

  const [activeCaptureId, setActiveCaptureId] = useState<string | null>(null);
  const [recordingCaptureId, setRecordingCaptureId] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [httpEvents, setHttpEvents] = useState<CapturedHttpEvent[]>([]);
  const [sqlEvents, setSqlEvents] = useState<CapturedSqlStatement[]>([]);

  const [selectedTrace, setSelectedTrace] = useState<CausalTrace | null>(null);
  const [inspectorTarget, setInspectorTarget] = useState<{ owner: string; name: string }>({
    owner: 'TASY',
    name: 'FECHAR_CONTA_PACIENTE',
  });
  const [diffInitialTraceIdA, setDiffInitialTraceIdA] = useState<string | null>(null);

  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authUser, setAuthUser] = useState('adm');
  const [authPass, setAuthPass] = useState('');
  const [authEstab, setAuthEstab] = useState(1);
  const [authPerfil, setAuthPerfil] = useState(12);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 3200);
  }, []);

  const refreshLists = useCallback(async () => {
    const [h, capRes, trRes, catRes] = await Promise.all([
      api.getHealth(),
      api.listCaptures(),
      api.listTraces(),
      api.getCatalogSummary(),
    ]);
    setHealth(h);
    setCaptures(capRes.captures);
    setTraces(trRes.traces);
    setCatalogObjects(catRes.objects);

    if (!activeCaptureId && capRes.captures[0]) {
      setActiveCaptureId(capRes.captures[0].captureId);
    }
    if (!selectedTrace && trRes.traces[0]) {
      setSelectedTrace(trRes.traces[0]);
    }
  }, [activeCaptureId, selectedTrace]);

  useEffect(() => {
    refreshLists().catch(() => {});
  }, []);

  const loadCaptureEvents = useCallback(async (captureId: string) => {
    try {
      const detail = await api.getCaptureDetail(captureId);
      setHttpEvents(detail.httpEvents);
      setSqlEvents(detail.sqlEvents);
    } catch {
      setHttpEvents([]);
      setSqlEvents([]);
    }
  }, []);

  useEffect(() => {
    if (activeCaptureId) {
      loadCaptureEvents(activeCaptureId);
    }
  }, [activeCaptureId, loadCaptureEvents]);

  useEffect(() => {
    if (!recordingCaptureId) {
      setRecordingSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [recordingCaptureId]);

  const handleWsMessage = useCallback(
    (msg: LiveTraceMessage) => {
      if (msg.type === 'INIT_SYNC') {
        const p = msg.payload as {
          httpEvents?: CapturedHttpEvent[];
          sqlEvents?: CapturedSqlStatement[];
        };
        if (p.httpEvents) setHttpEvents(p.httpEvents);
        if (p.sqlEvents) setSqlEvents(p.sqlEvents);
      } else if (msg.type === 'HTTP_EVENT') {
        const ev = msg.payload as CapturedHttpEvent;
        setHttpEvents((prev) => (prev.some((x) => x.id === ev.id) ? prev : [...prev, ev]));
      } else if (msg.type === 'SQL_EVENT') {
        const sq = msg.payload as CapturedSqlStatement;
        setSqlEvents((prev) => (prev.some((x) => x.id === sq.id) ? prev : [...prev, sq]));
      } else if (msg.type === 'WARNING') {
        const w = msg.payload as { message?: string };
        if (w.message) showToast(w.message);
      }
    },
    [showToast]
  );

  const { connected: wsConnected } = useLiveTraceSocket(
    recordingCaptureId || activeCaptureId,
    handleWsMessage
  );

  const handleStartCapture = async (cfg: {
    title: string;
    enableProxyCapture: boolean;
    enableTasyNativeTrace: boolean;
    enableDbmsMonitor: boolean;
    oracleTargets: Array<{ sid?: number; serial?: number; username?: string; module?: string }>;
  }) => {
    const session = await api.startCapture({
      ...cfg,
      pollingIntervalMs: 750,
    });
    setRecordingCaptureId(session.captureId);
    setActiveCaptureId(session.captureId);
    setHttpEvents([]);
    setSqlEvents([]);
    setActiveWorkspace('live-capture');
    await refreshLists();
    showToast(`Captura ao vivo iniciada (${session.captureId})`);
  };

  const handleStopCapture = useCallback(async () => {
    if (!recordingCaptureId) return;
    const res = await api.stopCapture(recordingCaptureId);
    setRecordingCaptureId(null);
    await refreshLists();
    if (res.trace) {
      setSelectedTrace(res.trace);
    }
    showToast(`Captura encerrada · Explicação causal ${res.trace.traceId} gerada`);
  }, [recordingCaptureId, refreshLists, showToast]);

  const handleToggleRecording = useCallback(async () => {
    if (recordingCaptureId) {
      await handleStopCapture();
    } else {
      await handleStartCapture({
        title: `Captura Rápida HML · ${new Date().toLocaleTimeString('pt-BR')}`,
        enableProxyCapture: true,
        enableTasyNativeTrace: true,
        enableDbmsMonitor: false,
        oracleTargets: [{ sid: 412, serial: 28941, username: 'TASY' }],
      });
    }
  }, [recordingCaptureId, handleStopCapture]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleToggleRecording();
      } else if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
        setAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleRecording]);

  const handleToggleTasyTrace = async () => {
    const next = !(health?.tasyAppServer.traceActive ?? false);
    const res = await api.tasyToggleTrace(next);
    setHealth((prev) =>
      prev ? { ...prev, tasyAppServer: { ...prev.tasyAppServer, traceActive: res.traceActive } } : prev
    );
    showToast(`Trace nativo Tasy ${res.traceActive ? 'ativado' : 'desativado'}`);
  };

  const handleSelectTrace = async (traceId: string) => {
    const t = await api.getTrace(traceId);
    setSelectedTrace(t);
    setActiveWorkspace('explainer');
  };

  const handleBuildTrace = async (input: {
    cdFuncao?: number;
    objectName?: string;
    context: Record<string, unknown>;
  }) => {
    const t = await api.buildCausalTrace(input);
    setSelectedTrace(t);
    await refreshLists();
    showToast(`Análise causal gerada (${t.traceId})`);
  };

  const handleExplainEvent = async (opts: { captureId: string; httpEventId?: string; sqlId?: string }) => {
    const t = await api.buildCausalTrace(opts);
    setSelectedTrace(t);
    setActiveWorkspace('explainer');
    await refreshLists();
  };

  const handleInspectPlsql = (owner: string, name: string) => {
    setInspectorTarget({ owner, name });
    setActiveWorkspace('plsql-inspector');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.tasyLogin({
      username: authUser,
      password: authPass || undefined,
      cdEstabelecimento: authEstab,
      cdPerfil: authPerfil,
    });
    setAuthModalOpen(false);
    await refreshLists();
    showToast(`Sessão Tasy atualizada para ${authUser} (Estab ${authEstab} / Perfil ${authPerfil})`);
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex">
      <Sidebar
        activeWorkspace={activeWorkspace}
        onSelectWorkspace={setActiveWorkspace}
        health={health}
        recordingCaptureId={recordingCaptureId}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeWorkspace={activeWorkspace}
          health={health}
          recordingCaptureId={recordingCaptureId}
          recordingSeconds={recordingSeconds}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onToggleRecording={handleToggleRecording}
          onToggleTasyTrace={handleToggleTasyTrace}
          onOpenAuthModal={() => setAuthModalOpen(true)}
        />

        <main className="flex-1 p-5 overflow-y-auto">
          {activeWorkspace === 'live-capture' ? (
            <LiveCaptureWorkspace
              captures={captures}
              activeCaptureId={activeCaptureId}
              recordingCaptureId={recordingCaptureId}
              httpEvents={httpEvents}
              sqlEvents={sqlEvents}
              wsConnected={wsConnected}
              onSelectCapture={setActiveCaptureId}
              onStartCapture={handleStartCapture}
              onStopCapture={handleStopCapture}
              onExplainEvent={handleExplainEvent}
              onInspectPlsql={handleInspectPlsql}
            />
          ) : null}

          {activeWorkspace === 'explainer' ? (
            <CausalExplainerWorkspace
              traces={traces}
              selectedTrace={selectedTrace}
              onSelectTrace={handleSelectTrace}
              onBuildTrace={handleBuildTrace}
              onOpenDiffWithTrace={(id) => {
                setDiffInitialTraceIdA(id);
                setActiveWorkspace('diff');
              }}
              onInspectPlsql={handleInspectPlsql}
            />
          ) : null}

          {activeWorkspace === 'plsql-inspector' ? (
            <PlsqlInspectorWorkspace
              initialOwner={inspectorTarget.owner}
              initialObjectName={inspectorTarget.name}
            />
          ) : null}

          {activeWorkspace === 'parameters' ? <ParametersWorkspace /> : null}

          {activeWorkspace === 'diff' ? (
            <DiffWorkspace traces={traces} initialTraceIdA={diffInitialTraceIdA} />
          ) : null}

          {activeWorkspace === 'catalog' ? (
            <CatalogWorkspace onInspectPlsql={handleInspectPlsql} />
          ) : null}

          {activeWorkspace === 'sessions' ? (
            <SessionsWorkspace
              traces={traces}
              captures={captures}
              onOpenTrace={handleSelectTrace}
              onOpenCapture={(capId) => {
                setActiveCaptureId(capId);
                setActiveWorkspace('live-capture');
              }}
              onRefreshLists={refreshLists}
            />
          ) : null}
        </main>
      </div>

      {/* Paleta de Comandos Ctrl+K */}
      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        traces={traces}
        catalogObjects={catalogObjects}
        onNavigateWorkspace={setActiveWorkspace}
        onOpenTrace={handleSelectTrace}
        onOpenPlsqlObject={handleInspectPlsql}
        onOpenCatalogObject={() => setActiveWorkspace('catalog')}
      />

      {/* Modal Sessão & Perfil TasyAppServer */}
      {authModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 dark:bg-[#040811]/80"
          onClick={() => setAuthModalOpen(false)}
        >
          <form
            onSubmit={handleAuthSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-5 space-y-4 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Sessão &amp; Perfil TasyAppServer HML
              </h2>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <label className="block">
                <span className="text-[var(--text-secondary)] block mb-1">Usuário Tasy</span>
                <input
                  type="text"
                  value={authUser}
                  onChange={(e) => setAuthUser(e.target.value)}
                  className="w-full px-3 py-1.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[var(--text-secondary)] block mb-1">
                  Senha (opcional em modo HML simulado)
                </span>
                <input
                  type="password"
                  value={authPass}
                  onChange={(e) => setAuthPass(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-1.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] font-mono"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[var(--text-secondary)] block mb-1">CD_ESTABELECIMENTO</span>
                  <input
                    type="number"
                    value={authEstab}
                    onChange={(e) => setAuthEstab(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--text-secondary)] block mb-1">CD_PERFIL</span>
                  <input
                    type="number"
                    value={authPerfil}
                    onChange={(e) => setAuthPerfil(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] font-mono"
                  />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="px-3 py-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold rounded"
              >
                Aplicar Sessão
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Toast discreto de feedback */}
      {toastMsg ? (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2.5 bg-[var(--bg-surface)] border border-[#2563EB] rounded-md text-xs text-[var(--text-primary)] shadow-lg">
          {toastMsg}
        </div>
      ) : null}
    </div>
  );
}
