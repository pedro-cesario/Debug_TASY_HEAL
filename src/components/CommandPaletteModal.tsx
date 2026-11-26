import { Code2, Database, FileSearch, GitCompare, History, PlayCircle, Search, Sliders, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CatalogObject, CausalTrace } from '../shared/types';

export type WorkspaceId =
  | 'live-capture'
  | 'explainer'
  | 'plsql-inspector'
  | 'parameters'
  | 'diff'
  | 'catalog'
  | 'sessions';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  traces: CausalTrace[];
  catalogObjects: CatalogObject[];
  onNavigateWorkspace: (ws: WorkspaceId) => void;
  onOpenTrace: (traceId: string) => void;
  onOpenPlsqlObject: (owner: string, name: string) => void;
  onOpenCatalogObject: (obj: CatalogObject) => void;
}

export function CommandPaletteModal({
  open,
  onClose,
  traces,
  catalogObjects,
  onNavigateWorkspace,
  onOpenTrace,
  onOpenPlsqlObject,
  onOpenCatalogObject,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) {
      setQuery('');
    }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{
      id: string;
      group: string;
      title: string;
      subtitle: string;
      action: () => void;
      icon: typeof Search;
    }> = [];

    const workspaces: Array<{ id: WorkspaceId; label: string; desc: string; icon: typeof Search }> = [
      { id: 'live-capture', label: 'Captura ao Vivo (Live Capture)', desc: 'Timeline Proxy TasyAppServer + Oracle', icon: PlayCircle },
      { id: 'explainer', label: 'Explicador Causal', desc: 'Por que chegou nesse resultado?', icon: FileSearch },
      { id: 'plsql-inspector', label: 'Inspetor PL/SQL & Regras', desc: 'ALL_SOURCE, dependências e Preview SELECT', icon: Code2 },
      { id: 'parameters', label: 'Parâmetros Tasy', desc: 'Hierarquia e comparação Estab/Perfil', icon: Sliders },
      { id: 'diff', label: 'Comparador Causal A vs B', desc: 'Diff de parâmetros, regras, binds e payload', icon: GitCompare },
      { id: 'catalog', label: 'Catálogo Tasy & Capacidades', desc: 'Tabelas classificadas e CapabilityProbe', icon: Database },
      { id: 'sessions', label: 'Sessões Salvas & Exportação', desc: 'Histórico SQLite e pacotes .md / .json / .zip', icon: History },
    ];

    for (const w of workspaces) {
      if (!q || w.label.toLowerCase().includes(q) || w.desc.toLowerCase().includes(q)) {
        list.push({
          id: `ws_${w.id}`,
          group: 'Workspaces',
          title: w.label,
          subtitle: w.desc,
          icon: w.icon,
          action: () => {
            onNavigateWorkspace(w.id);
            onClose();
          },
        });
      }
    }

    for (const t of traces.slice(0, 12)) {
      if (
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.traceId.toLowerCase().includes(q) ||
        t.summary.headline.toLowerCase().includes(q)
      ) {
        list.push({
          id: `tr_${t.traceId}`,
          group: 'Traces Causais',
          title: t.title,
          subtitle: `${t.traceId} · ${t.summary.outcomeType}`,
          icon: FileSearch,
          action: () => {
            onOpenTrace(t.traceId);
            onClose();
          },
        });
      }
    }

    for (const obj of catalogObjects.slice(0, 20)) {
      const fnText = obj.cdFuncaoRelacionada ? `Função ${obj.cdFuncaoRelacionada}` : '';
      if (
        !q ||
        obj.objectName.toLowerCase().includes(q) ||
        fnText.toLowerCase().includes(q) ||
        obj.category.toLowerCase().includes(q)
      ) {
        const isPlsql = ['PROCEDURE', 'FUNCTION', 'PACKAGE', 'PACKAGE BODY'].includes(obj.objectType);
        list.push({
          id: `cat_${obj.owner}_${obj.objectName}`,
          group: isPlsql ? 'Objetos PL/SQL' : 'Catálogo Tasy',
          title: `${obj.owner}.${obj.objectName}`,
          subtitle: `${obj.objectType} · ${obj.category}${fnText ? ` · ${fnText}` : ''}`,
          icon: isPlsql ? Code2 : Database,
          action: () => {
            if (isPlsql) {
              onOpenPlsqlObject(obj.owner, obj.objectName);
            } else {
              onOpenCatalogObject(obj);
            }
            onClose();
          },
        });
      }
    }

    return list.slice(0, 16);
  }, [query, traces, catalogObjects, onNavigateWorkspace, onOpenTrace, onOpenPlsqlObject, onOpenCatalogObject, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-slate-950/55 dark:bg-[#040811]/80 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-inset)]">
          <Search className="w-4 h-4 text-blue-600 dark:text-[#38BDF8] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ir para workspace, CD_FUNCAO (ex: 6001), objeto PL/SQL, tabela ou trace..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded transition-colors"
            aria-label="Fechar paleta de comandos"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              Nenhum resultado encontrado para &quot;{query}&quot;.
            </div>
          ) : (
            items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.action}
                  className="w-full flex items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-[var(--bg-elevated)] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 text-blue-600 dark:text-[#38BDF8] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">{item.title}</div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] whitespace-nowrap shrink-0">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
