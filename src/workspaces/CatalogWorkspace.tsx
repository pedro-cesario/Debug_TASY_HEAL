import { CheckCircle2, RefreshCw, Search, ShieldAlert, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { CapabilityMatrix, CatalogCategory, CatalogObject, CatalogSummary } from '../shared/types';

interface CatalogWorkspaceProps {
  onInspectPlsql: (owner: string, name: string) => void;
}

const CATEGORY_TABS: Array<{ id: 'ALL' | CatalogCategory; label: string }> = [
  { id: 'ALL', label: 'Todos' },
  { id: 'RULE_TABLE', label: 'Tabelas de Regras' },
  { id: 'PARAM_TABLE', label: 'Parâmetros' },
  { id: 'FUNCTION_META', label: 'Funções & Base' },
  { id: 'LOG_AUDIT', label: 'Logs & Auditoria' },
  { id: 'GTT_TEMP', label: 'GTTs (Temporárias)' },
  { id: 'INVALID_OBJECT', label: 'Objetos Inválidos' },
];

export function CatalogWorkspace({ onInspectPlsql }: CatalogWorkspaceProps) {
  const [summary, setSummary] = useState<CatalogSummary | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilityMatrix | null>(null);
  const [capMessage, setCapMessage] = useState('');
  const [activeCategory, setActiveCategory] = useState<'ALL' | CatalogCategory>('ALL');
  const [search, setSearch] = useState('');
  const [selectedObj, setSelectedObj] = useState<CatalogObject | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadAll = async () => {
    const [cat, cap] = await Promise.all([api.getCatalogSummary(), api.getCapabilities()]);
    setSummary(cat);
    setCapabilities(cap.capabilities);
    setCapMessage(cap.message);
    if (cat.objects[0] && !selectedObj) {
      setSelectedObj(cat.objects[0]);
    }
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const updated = await api.refreshCatalog('TASY');
      setSummary(updated);
    } finally {
      setRefreshing(false);
    }
  };

  const objects = (summary?.objects ?? []).filter((o) => {
    if (activeCategory !== 'ALL' && o.category !== activeCategory) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      o.objectName.toLowerCase().includes(q) ||
      (o.description ?? '').toLowerCase().includes(q) ||
      o.contextKeys.some((k) => k.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-4">
      {/* Barra de Busca e Atualização de Catálogo */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar tabela, view, coluna chave ou objeto..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] placeholder-[var(--text-muted)]"
            />
          </div>
          <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
            <span className="font-mono tabular-nums">
              {summary ? `${summary.totalObjects} objetos indexados` : '...'}
            </span>
            <button
              type="button"
              disabled={refreshing}
              onClick={handleRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium bg-[var(--bg-elevated)] hover:brightness-95 dark:hover:brightness-110 border border-[var(--border-hairline)] text-[var(--text-primary)] rounded whitespace-nowrap transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Reescanear Catálogo
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded-md w-fit">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveCategory(tab.id)}
              className={`px-2.5 py-1 text-xs rounded whitespace-nowrap transition-colors ${
                activeCategory === tab.id
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              {tab.label}
              {tab.id !== 'ALL' && summary ? ` (${summary.counts[tab.id] ?? 0})` : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Lista do Catálogo + Detalhes de Colunas / Constraints / Triggers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
          <div className="max-h-[420px] overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {objects.map((obj) => {
              const isSelected =
                selectedObj?.objectName === obj.objectName && selectedObj?.objectType === obj.objectType;
              return (
                <button
                  key={`${obj.owner}.${obj.objectName}.${obj.objectType}`}
                  type="button"
                  onClick={() => setSelectedObj(obj)}
                  className={`w-full px-4 py-2.5 text-left transition-colors ${
                    isSelected ? 'bg-[#2563EB]/12 dark:bg-[#2563EB]/15' : 'hover:bg-[var(--bg-elevated)]/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-[var(--text-primary)]">
                      {obj.owner}.{obj.objectName}
                    </span>
                    <span className="font-mono text-[11px] text-sky-700 dark:text-[#38BDF8] whitespace-nowrap">
                      {obj.objectType} · {obj.category}
                      {obj.status === 'INVALID' ? ' · INVALID' : ''}
                    </span>
                  </div>
                  {obj.description ? (
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">{obj.description}</div>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3 text-xs">
          {selectedObj ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
                <div>
                  <div className="font-mono text-[11px] text-sky-700 dark:text-[#38BDF8]">
                    {selectedObj.objectType} · {selectedObj.category}
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">{selectedObj.objectName}</h3>
                </div>
                {['PROCEDURE', 'FUNCTION', 'PACKAGE', 'PACKAGE BODY'].includes(selectedObj.objectType) ? (
                  <button
                    type="button"
                    onClick={() => onInspectPlsql(selectedObj.owner, selectedObj.objectName)}
                    className="px-2.5 py-1 text-[11px] font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded whitespace-nowrap transition-colors"
                  >
                    Abrir no Inspetor
                  </button>
                ) : null}
              </div>

              {selectedObj.temporary === 'Y' ? (
                <div className="p-2.5 bg-amber-500/10 border border-amber-500/40 rounded text-amber-800 dark:text-[#FBBF24] flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Global Temporary Table ({selectedObj.duration ?? 'SYS$SESSION'})</span>
                </div>
              ) : null}

              <div>
                <div className="font-semibold text-[var(--text-secondary)] mb-1">Chaves de Contexto Mapeadas</div>
                <div className="text-[11px] font-mono text-[var(--text-muted)]">
                  {selectedObj.contextKeys.join(' · ') || 'Nenhuma coluna de contexto mapeada'}
                </div>
              </div>

              {selectedObj.columns && selectedObj.columns.length > 0 ? (
                <div>
                  <div className="font-semibold text-[var(--text-secondary)] mb-1">
                    Colunas ({selectedObj.columns.length})
                  </div>
                  <div className="max-h-48 overflow-y-auto border border-[var(--border-hairline)] rounded bg-[var(--bg-inset)]">
                    <table className="w-full text-left font-mono text-[11px]">
                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {selectedObj.columns.map((c) => (
                          <tr key={c.columnName}>
                            <td className="px-2 py-1 text-[var(--text-primary)]">{c.columnName}</td>
                            <td className="px-2 py-1 text-sky-700 dark:text-[#38BDF8]">{c.dataType}</td>
                            <td className="px-2 py-1 text-right text-[var(--text-muted)]">
                              {c.isContextKey ? 'CHAVE' : c.nullable ? 'NULL' : 'NOT NULL'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {/* Painel CapabilityProbe */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Diagnóstico de Capacidades Oracle (CapabilityProbe)
          </h3>
          <span className="text-xs text-[var(--text-muted)]">{capMessage}</span>
        </div>

        {capabilities ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs font-mono">
            {Object.entries(capabilities).map(([key, ok]) => (
              <div
                key={key}
                className="px-2.5 py-2 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded flex items-center justify-between gap-1.5"
              >
                <span className="truncate text-[var(--text-secondary)]" title={key}>
                  {key}
                </span>
                {ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-[#10B981] shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-amber-600 dark:text-[#F59E0B] shrink-0" />
                )}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
