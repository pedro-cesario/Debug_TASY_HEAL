import { GitCompare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { CausalDiff, CausalTrace } from '../shared/types';

interface DiffWorkspaceProps {
  traces: CausalTrace[];
  initialTraceIdA?: string | null;
}

export function DiffWorkspace({ traces, initialTraceIdA }: DiffWorkspaceProps) {
  const [traceIdA, setTraceIdA] = useState<string>(initialTraceIdA || traces[0]?.traceId || '');
  const [traceIdB, setTraceIdB] = useState<string>(traces[1]?.traceId || traces[0]?.traceId || '');
  const [diff, setDiff] = useState<CausalDiff | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'PARAMS' | 'RULES' | 'SQLS' | 'PAYLOAD'>('PARAMS');

  useEffect(() => {
    if (initialTraceIdA) {
      setTraceIdA(initialTraceIdA);
    } else if (!traceIdA && traces[0]) {
      setTraceIdA(traces[0].traceId);
    }
    if (!traceIdB && traces.length > 1) {
      setTraceIdB(traces[1].traceId);
    }
  }, [initialTraceIdA, traces]);

  const runCompare = async () => {
    if (!traceIdA || !traceIdB) return;
    setLoading(true);
    try {
      const res = await api.compareTraces({ traceIdA, traceIdB });
      setDiff(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (traceIdA && traceIdB) {
      runCompare().catch(() => {});
    }
  }, [traceIdA, traceIdB]);

  return (
    <div className="space-y-4">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-end text-xs">
        <div className="lg:col-span-5">
          <label className="block text-sky-700 dark:text-[#38BDF8] font-semibold mb-1">
            Cenário A (Base / Referência)
          </label>
          <select
            value={traceIdA}
            onChange={(e) => setTraceIdA(e.target.value)}
            className="w-full px-3 py-2 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
          >
            {traces.map((t) => (
              <option key={t.traceId} value={t.traceId}>
                {t.title} ({t.summary.outcomeType})
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-5">
          <label className="block text-violet-700 dark:text-[#A78BFA] font-semibold mb-1">Cenário B (Comparado)</label>
          <select
            value={traceIdB}
            onChange={(e) => setTraceIdB(e.target.value)}
            className="w-full px-3 py-2 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
          >
            {traces.map((t) => (
              <option key={t.traceId} value={t.traceId}>
                {t.title} ({t.summary.outcomeType})
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <button
            type="button"
            disabled={loading}
            onClick={runCompare}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded whitespace-nowrap transition-colors"
          >
            <GitCompare className="w-3.5 h-3.5" />
            {loading ? 'Comparando...' : 'Comparar'}
          </button>
        </div>
      </div>

      {diff ? (
        <>
          {/* Resumo de Divergências */}
          <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <div className="text-[var(--text-muted)]">Desfecho A vs Desfecho B</div>
              <div className="font-mono font-semibold text-[var(--text-primary)]">
                <span className="text-sky-700 dark:text-[#38BDF8]">{diff.outcomeA}</span>
                <span className="mx-2 text-[var(--text-muted)]">vs</span>
                <span className="text-violet-700 dark:text-[#A78BFA]">{diff.outcomeB}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 font-mono tabular-nums">
              <div>
                <div className="text-[var(--text-muted)]">Parâmetros divergentes</div>
                <div className="text-base font-bold text-amber-700 dark:text-[#F59E0B]">
                  {diff.summaryCounts.parameterDiffs}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Regras divergentes</div>
                <div className="text-base font-bold text-red-700 dark:text-[#EF4444]">
                  {diff.summaryCounts.ruleDiffs}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">SQLs / Binds distintos</div>
                <div className="text-base font-bold text-cyan-700 dark:text-[#22D3EE]">
                  {diff.summaryCounts.sqlDiffs}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg w-fit">
            {(
              [
                ['PARAMS', `Parâmetros (${diff.parameterDiffs.length})`],
                ['RULES', `Regras (${diff.ruleDiffs.length})`],
                ['SQLS', `SQLs & Binds (${diff.sqlDiffs.length})`],
                ['PAYLOAD', 'Payload / JSON Side-by-Side'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  activeTab === id
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'PARAMS' ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
              {diff.parameterDiffs.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">Nenhuma divergência nos parâmetros resolvidos.</div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)]">
                    <tr>
                      <th className="px-3 py-2">Parâmetro</th>
                      <th className="px-3 py-2">Cenário A</th>
                      <th className="px-3 py-2">Cenário B</th>
                      <th className="px-3 py-2">Impacto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {diff.parameterDiffs.map((d) => (
                      <tr key={d.cdParametro}>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-semibold text-[var(--text-primary)]">{d.cdParametro}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">Função {d.cdFuncao}</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-sky-700 dark:text-[#38BDF8]">
                          &apos;{d.valueA}&apos; · <span className="text-[var(--text-muted)]">{d.levelA}</span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-violet-700 dark:text-[#A78BFA]">
                          &apos;{d.valueB}&apos; · <span className="text-[var(--text-muted)]">{d.levelB}</span>
                        </td>
                        <td className="px-3 py-2.5 text-[var(--text-secondary)]">{d.impactNote}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : null}

          {activeTab === 'RULES' ? (
            <div className="space-y-3">
              {diff.ruleDiffs.length === 0 ? (
                <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-6 text-xs text-[var(--text-muted)]">
                  Todas as regras tiveram o mesmo resultado nos cenários A e B.
                </div>
              ) : (
                diff.ruleDiffs.map((r) => (
                  <div
                    key={r.ruleId}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">{r.ruleName}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]">{r.ruleTable}</div>
                      </div>
                      <div className="font-mono">
                        <span className="text-sky-700 dark:text-[#38BDF8]">{r.statusA}</span>
                        <span className="mx-2 text-[var(--text-muted)]">→</span>
                        <span className="text-violet-700 dark:text-[#A78BFA]">{r.statusB}</span>
                      </div>
                    </div>
                    {r.divergingCriteria.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--border-hairline)]">
                        {r.divergingCriteria.map((c) => (
                          <div
                            key={c.columnName}
                            className="p-2 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded font-mono text-[11px]"
                          >
                            <div className="text-[var(--text-secondary)] font-semibold">{c.columnName}</div>
                            <div className="text-sky-700 dark:text-[#38BDF8] mt-0.5">
                              A: {c.actualA} ({c.statusA})
                            </div>
                            <div className="text-violet-700 dark:text-[#A78BFA]">
                              B: {c.actualB} ({c.statusB})
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          ) : null}

          {activeTab === 'SQLS' ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg divide-y divide-[var(--border-hairline)]">
              {diff.sqlDiffs.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">Nenhuma diferença de SQL ou Bind encontrada.</div>
              ) : (
                diff.sqlDiffs.map((s) => (
                  <div key={s.sqlId} className="p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between font-mono">
                      <span className="text-cyan-700 dark:text-[#22D3EE] font-semibold">{s.sqlId}</span>
                      <span className="text-amber-700 dark:text-[#F59E0B]">{s.presence}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[var(--text-secondary)]">{s.summary}...</div>
                    <div className="flex gap-6 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                      <span>Linhas A: {s.rowsA ?? '-'}</span>
                      <span>Linhas B: {s.rowsB ?? '-'}</span>
                    </div>
                    {s.bindDifferences.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {s.bindDifferences.map((b) => (
                          <div
                            key={b.name}
                            className="p-2 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded font-mono text-[11px]"
                          >
                            <span className="text-[var(--text-primary)] font-semibold">{b.name}</span>:{' '}
                            <span className="text-sky-700 dark:text-[#38BDF8]">{b.valueA}</span> vs{' '}
                            <span className="text-violet-700 dark:text-[#A78BFA]">{b.valueB}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          ) : null}

          {activeTab === 'PAYLOAD' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)] text-xs font-semibold text-sky-700 dark:text-[#38BDF8]">
                  Cenário A · {diff.titleA}
                </div>
                <pre className="p-3 font-mono text-[11px] text-[var(--text-secondary)] bg-[var(--bg-inset)] overflow-auto max-h-96">
                  {diff.payloadA}
                </pre>
              </div>
              <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)] text-xs font-semibold text-violet-700 dark:text-[#A78BFA]">
                  Cenário B · {diff.titleB}
                </div>
                <pre className="p-3 font-mono text-[11px] text-[var(--text-secondary)] bg-[var(--bg-inset)] overflow-auto max-h-96">
                  {diff.payloadB}
                </pre>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
