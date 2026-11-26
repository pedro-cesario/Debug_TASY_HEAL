import { Moon, Play, ShieldCheck, Square, Sun, Terminal, UserCheck } from 'lucide-react';
import type { HealthStatus } from '../shared/types';
import type { WorkspaceId } from './CommandPaletteModal';

interface TopBarProps {
  activeWorkspace: WorkspaceId;
  health: HealthStatus | null;
  recordingCaptureId: string | null;
  recordingSeconds: number;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onToggleRecording: () => void;
  onToggleTasyTrace: () => void;
  onOpenAuthModal: () => void;
}

const WORKSPACE_TITLES: Record<WorkspaceId, string> = {
  'live-capture': 'Captura ao Vivo',
  explainer: 'Explicador Causal',
  'plsql-inspector': 'Inspetor PL/SQL & Regras',
  parameters: 'Parâmetros Tasy',
  diff: 'Comparador Causal A vs B',
  catalog: 'Catálogo Tasy & Capacidades',
  sessions: 'Sessões Salvas & Exportação',
};

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60)
    .toString()
    .padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function TopBar({
  activeWorkspace,
  health,
  recordingCaptureId,
  recordingSeconds,
  theme,
  onToggleTheme,
  onToggleRecording,
  onToggleTasyTrace,
  onOpenAuthModal,
}: TopBarProps) {
  const traceActive = health?.tasyAppServer.traceActive ?? false;

  return (
    <header className="h-14 shrink-0 px-5 bg-[var(--bg-header)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-6">
      {/* Zona 1: Breadcrumb do Workspace */}
      <div className="flex items-center gap-2 text-sm min-w-0">
        <span className="text-[var(--text-muted)] whitespace-nowrap">HEAL</span>
        <span className="text-[var(--text-muted)]">/</span>
        <h1 className="font-semibold text-[var(--text-primary)] truncate">{WORKSPACE_TITLES[activeWorkspace]}</h1>
      </div>

      {/* Zona 2: Indicadores Operacionais */}
      <div className="hidden lg:flex items-center gap-4 text-xs text-[var(--text-secondary)] whitespace-nowrap">
        <span className="font-mono tabular-nums">
          Oracle:{' '}
          <strong className={health?.oracle.connected ? 'text-emerald-600 dark:text-[#10B981]' : 'text-sky-700 dark:text-[#38BDF8]'}>
            {health?.oracle.connected ? 'THICK OK' : 'HML SIMULADO'}
          </strong>
        </span>
        <span className="text-[var(--border-hairline)]">|</span>
        <button
          type="button"
          onClick={onOpenAuthModal}
          className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
          title="Configurar sessão e perfil do TasyAppServer"
        >
          <UserCheck className="w-3.5 h-3.5 text-sky-600 dark:text-[#38BDF8]" />
          <span>
            Tasy:{' '}
            <strong className="text-[var(--text-primary)]">
              {health?.tasyAppServer.authenticatedUser ?? 'desconectado'}
            </strong>
          </span>
          <span className="text-[var(--text-muted)] font-mono tabular-nums">
            · E{health?.tasyAppServer.cdEstabelecimento ?? 1}/P{health?.tasyAppServer.cdPerfil ?? 12}
          </span>
        </button>
        <span className="text-[var(--border-hairline)]">|</span>
        <button
          type="button"
          onClick={onToggleTasyTrace}
          className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
            traceActive
              ? 'text-emerald-700 dark:text-[#10B981] font-medium'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>Trace Nativo: {traceActive ? 'ON' : 'OFF'}</span>
        </button>
        <span className="text-[var(--border-hairline)]">|</span>
        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-[#10B981] whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Read-Only</span>
        </span>
      </div>

      {/* Zona 3: Alternador Claro/Escuro + Ação Primária (F8) */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-md transition-colors whitespace-nowrap shrink-0"
          title={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-amber-500" />
              <span>Claro</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-blue-700" />
              <span>Escuro</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleRecording}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
            recordingCaptureId
              ? 'bg-[#EF4444] hover:bg-[#DC2626] text-white'
              : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
          }`}
          title="Atalho F8"
        >
          {recordingCaptureId ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              <span className="tabular-nums">Parar Captura ({formatDuration(recordingSeconds)})</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Iniciar Captura (F8)</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
