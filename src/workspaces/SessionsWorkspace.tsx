import { Download, ExternalLink, Save, Search } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import type { CaptureSession, CausalTrace } from '../shared/types';

interface SessionsWorkspaceProps {
  traces: CausalTrace[];
  captures: CaptureSession[];
  onOpenTrace: (traceId: string) => void;
  onOpenCapture: (captureId: string) => void;
  onRefreshLists: () => Promise<void>;
}

export function SessionsWorkspace({
  traces,
  captures,
  onOpenTrace,
  onOpenCapture,
  onRefreshLists,
}: SessionsWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [editingTraceId, setEditingTraceId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const q = query.trim().toLowerCase();
  const filteredTraces = traces.filter(
    (t) =>
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.traceId.toLowerCase().includes(q) ||
      t.notes.toLowerCase().includes(q) ||
      t.tags.some((tg) => tg.toLowerCase().includes(q))
  );

  const startEdit = (t: CausalTrace) => {
    setEditingTraceId(t.traceId);
    setNoteDraft(t.notes || '');
    setTagsDraft((t.tags ?? []).join(', '));
  };

  const saveMeta = async (traceId: string) => {
    setSaving(true);
    try {
      const tags = tagsDraft
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await api.updateTraceMeta(traceId, tags, noteDraft);
      setEditingTraceId(null);
      await onRefreshLists();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar histórico por título, tag, função ou anotação..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] placeholder-[var(--text-muted)]"
          />
        </div>
        <div className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
          {traces.length} análises causais · {captures.length} sessões de captura (SQLite local)
        </div>
      </div>

      {/* Análises Causais Persistidas */}
      <div className="space-y-3">
        {filteredTraces.map((t) => {
          const isEditing = editingTraceId === t.traceId;
          return (
            <div
              key={t.traceId}
              className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                    <span className="text-sky-700 dark:text-[#38BDF8]">{t.traceId}</span>
                    <span>·</span>
                    <span>{t.summary.outcomeType}</span>
                    <span>·</span>
                    <span>{new Date(t.createdAt).toLocaleString('pt-BR')}</span>
                    {t.tags.length > 0 ? (
                      <>
                        <span>·</span>
                        <span className="text-[var(--text-secondary)]">{t.tags.join(' / ')}</span>
                      </>
                    ) : null}
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t.title}</h3>
                  <p className="text-xs text-[var(--text-muted)]">{t.summary.headline}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenTrace(t.traceId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded whitespace-nowrap transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir Explicador
                  </button>
                  <a
                    href={`/api/export/${encodeURIComponent(t.traceId)}?format=md`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[var(--bg-elevated)] hover:brightness-95 dark:hover:brightness-110 border border-[var(--border-hairline)] text-[var(--text-secondary)] rounded whitespace-nowrap transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    .MD
                  </a>
                  <a
                    href={`/api/export/${encodeURIComponent(t.traceId)}?format=json`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[var(--bg-elevated)] hover:brightness-95 dark:hover:brightness-110 border border-[var(--border-hairline)] text-[var(--text-secondary)] rounded whitespace-nowrap transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    .JSON
                  </a>
                  <a
                    href={`/api/export/${encodeURIComponent(t.traceId)}?format=zip`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[var(--bg-elevated)] hover:brightness-95 dark:hover:brightness-110 border border-[var(--border-hairline)] text-sky-700 dark:text-[#38BDF8] rounded whitespace-nowrap transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    .ZIP
                  </a>
                </div>
              </div>

              {isEditing ? (
                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2 text-xs">
                  <input
                    type="text"
                    value={tagsDraft}
                    onChange={(e) => setTagsDraft(e.target.value)}
                    placeholder="Tags separadas por vírgula..."
                    className="w-full px-2.5 py-1.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] placeholder-[var(--text-muted)] font-mono"
                  />
                  <textarea
                    rows={2}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Anotações técnicas do analista..."
                    className="w-full px-2.5 py-1.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] placeholder-[var(--text-muted)]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => saveMeta(t.traceId)}
                      className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Salvar Anotação
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingTraceId(null)}
                      className="px-3 py-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-4 text-xs">
                  <span className="text-[var(--text-muted)] truncate">
                    {t.notes ? `Nota: ${t.notes}` : 'Sem anotações manuais.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => startEdit(t)}
                    className="text-sky-700 dark:text-[#38BDF8] hover:underline whitespace-nowrap shrink-0"
                  >
                    Editar tags / nota
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Capturas Brutas (Timeline) */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)] text-xs font-semibold text-[var(--text-primary)]">
          Capturas de Sessão Gravadas ({captures.length})
        </div>
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-[var(--bg-inset)] text-[var(--text-muted)] border-b border-[var(--border-hairline)]">
            <tr>
              <th className="px-3 py-2">Título</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">HTTP / SQL</th>
              <th className="px-3 py-2 text-right">Ação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {captures.map((c) => (
              <tr key={c.captureId} className="hover:bg-[var(--bg-elevated)]/60">
                <td className="px-3 py-2">
                  <div className="font-medium text-[var(--text-primary)]">{c.title}</div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)]">{c.captureId}</div>
                </td>
                <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">{c.status}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                  {c.httpCount} HTTP · {c.sqlCount} SQL
                </td>
                <td className="px-3 py-2 text-right">
                  <button
                    type="button"
                    onClick={() => onOpenCapture(c.captureId)}
                    className="text-sky-700 dark:text-[#38BDF8] hover:underline whitespace-nowrap"
                  >
                    Abrir Timeline →
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
