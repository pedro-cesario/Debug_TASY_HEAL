import {
  Activity,
  Code2,
  Database,
  FileSearch,
  GitCompare,
  History,
  Search,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import type { HealthStatus } from '../shared/types';
import type { WorkspaceId } from './CommandPaletteModal';

interface SidebarProps {
  activeWorkspace: WorkspaceId;
  onSelectWorkspace: (ws: WorkspaceId) => void;
  health: HealthStatus | null;
  recordingCaptureId: string | null;
  onOpenCommandPalette: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceId; label: string; hint: string; icon: typeof Activity }> = [
  { id: 'live-capture', label: 'Captura ao Vivo', hint: 'Proxy + Oracle', icon: Activity },
  { id: 'explainer', label: 'Explicador Causal', hint: 'Por que ocorreu?', icon: FileSearch },
  { id: 'plsql-inspector', label: 'Inspetor PL/SQL', hint: 'ALL_SOURCE / Views', icon: Code2 },
  { id: 'parameters', label: 'Parâmetros Tasy', hint: 'Estab / Perfil', icon: Sliders },
  { id: 'diff', label: 'Diff Causal A vs B', hint: 'Comparação', icon: GitCompare },
  { id: 'catalog', label: 'Catálogo Tasy', hint: 'Regras / GTT / Caps', icon: Database },
  { id: 'sessions', label: 'Sessões & Export', hint: 'SQLite / ZIP / MD', icon: History },
];

export function Sidebar({
  activeWorkspace,
  onSelectWorkspace,
  health,
  recordingCaptureId,
  onOpenCommandPalette,
}: SidebarProps) {
  return (
    <aside className="w-[248px] shrink-0 bg-[var(--bg-surface)] dark:bg-[#0D1524] border-r border-[var(--border-hairline)] flex flex-col justify-between select-none">
      <div>
        {/* Identidade Institucional HEAL */}
        <div className="px-4 py-4 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-[#2563EB] flex items-center justify-center text-white font-bold text-sm shrink-0">
              DT
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[var(--text-primary)] tracking-tight truncate">
                Debug_TASY HEAL
              </div>
              <div className="text-[11px] text-[var(--text-muted)] truncate">Console Tasy HML</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="mt-3 w-full flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded text-xs text-[var(--text-muted)] transition-colors"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 text-sky-600 dark:text-[#38BDF8] shrink-0" />
              <span className="truncate">Busca rápida...</span>
            </span>
            <kbd className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">Ctrl+K</kbd>
          </button>
        </div>

        {/* Navegação Workspaces */}
        <nav className="p-2.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeWorkspace === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectWorkspace(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-left transition-colors ${
                  isActive
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-white' : 'text-blue-600 dark:text-[#38BDF8]'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium leading-tight whitespace-nowrap truncate">
                    {item.label}
                  </div>
                  <div
                    className={`text-[11px] leading-tight truncate ${
                      isActive ? 'text-blue-100' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {item.hint}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Resumo Compacto do Ambiente HML */}
      <div className="p-3 border-t border-[var(--border-hairline)] bg-[var(--bg-inset)] dark:bg-[#0B1220] space-y-2 text-[11px]">
        <div className="flex items-center justify-between text-[var(--text-muted)]">
          <span>Modo Banco</span>
          <span className="font-mono font-medium text-[var(--text-primary)] tabular-nums">
            {health?.mode === 'ORACLE_LIVE' ? 'ORACLE THICK' : 'HML SIMULADO'}
          </span>
        </div>
        <div className="flex items-center justify-between text-[var(--text-muted)]">
          <span>TasyAppServer</span>
          <span className="font-mono text-[var(--text-primary)] tabular-nums">
            {health?.tasyAppServer.version ?? '5.03.1842'}
          </span>
        </div>
        <div className="flex items-center justify-between text-[var(--text-muted)]">
          <span>Base Local SQLite</span>
          <span className="font-mono text-[var(--text-primary)] tabular-nums">
            {health ? `${health.sqlite.savedTraces} traces · ${health.sqlite.catalogObjects} obj` : '...'}
          </span>
        </div>
        {recordingCaptureId ? (
          <div className="pt-1.5 border-t border-[var(--border-hairline)] flex items-center justify-between text-amber-700 dark:text-[#F59E0B] font-mono">
            <span>Gravando</span>
            <span className="truncate max-w-[130px]">{recordingCaptureId}</span>
          </div>
        ) : (
          <div className="pt-1.5 border-t border-[var(--border-hairline)] flex items-center gap-1.5 text-emerald-700 dark:text-[#10B981]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Read-Only Guard ativo</span>
          </div>
        )}
      </div>
    </aside>
  );
}
