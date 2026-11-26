import { ArrowLeftRight, Search, Sliders } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ParameterResolution } from '../shared/types';

export function ParametersWorkspace() {
  const [cdFuncao, setCdFuncao] = useState<string>('');
  const [filtro, setFiltro] = useState('');
  const [estabA, setEstabA] = useState(1);
  const [perfilA, setPerfilA] = useState(12);
  const [estabB, setEstabB] = useState(2);
  const [perfilB, setPerfilB] = useState(19);
  const [compareMode, setCompareMode] = useState(true);

  const [singleList, setSingleList] = useState<ParameterResolution[]>([]);
  const [compareRows, setCompareRows] = useState<
    Array<{
      nrSequencia: number;
      cdParametro: string;
      cdFuncao: number;
      dsParametro: string;
      resA: ParameterResolution;
      resB: ParameterResolution;
      diverges: boolean;
    }>
  >([]);

  const loadData = async () => {
    const fnNum = cdFuncao.trim() ? Number(cdFuncao.trim()) : undefined;
    if (compareMode) {
      const res = await api.compareParameters({
        cdFuncao: fnNum,
        contextA: { cdEstabelecimento: estabA, cdPerfil: perfilA },
        contextB: { cdEstabelecimento: estabB, cdPerfil: perfilB },
      });
      const q = filtro.trim().toLowerCase();
      setCompareRows(
        q
          ? res.rows.filter(
              (r) =>
                r.cdParametro.toLowerCase().includes(q) ||
                r.dsParametro.toLowerCase().includes(q) ||
                String(r.nrSequencia).includes(q)
            )
          : res.rows
      );
    } else {
      const res = await api.resolveParameters({
        cdFuncao: fnNum,
        filtro: filtro || undefined,
        context: { cdEstabelecimento: estabA, cdPerfil: perfilA },
      });
      setSingleList(res.parameters);
    }
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, [cdFuncao, filtro, estabA, perfilA, estabB, perfilB, compareMode]);

  return (
    <div className="space-y-4">
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2" />
              <input
                type="text"
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Buscar por código, sequência ou descrição..."
                className="w-64 pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] placeholder-[var(--text-muted)]"
              />
            </div>
            <select
              value={cdFuncao}
              onChange={(e) => setCdFuncao(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
            >
              <option value="">Todas as funções</option>
              <option value="6001">Função 6001 · Fechamento Conta</option>
              <option value="4120">Função 4120 · Razão Contábil</option>
              <option value="2310">Função 2310 · Prescrição SADT</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setCompareMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              compareMode
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : 'bg-[var(--bg-elevated)] border-[var(--border-hairline)] text-[var(--text-primary)]'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            {compareMode ? 'Matriz Comparativa (A vs B) Ativa' : 'Comparar 2 Estabelecimentos / Perfis'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-hairline)] text-xs">
          <div className="flex flex-wrap items-center gap-3 p-2.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded">
            <span className="font-semibold text-sky-700 dark:text-[#38BDF8]">Contexto A:</span>
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--text-muted)]">Estab</span>
              <select
                value={estabA}
                onChange={(e) => setEstabA(Number(e.target.value))}
                className="px-2 py-1 font-mono bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
              >
                <option value={1}>1 · HEAL Matriz</option>
                <option value={2}>2 · HEAL Anexo SUS</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--text-muted)]">Perfil</span>
              <select
                value={perfilA}
                onChange={(e) => setPerfilA(Number(e.target.value))}
                className="px-2 py-1 font-mono bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
              >
                <option value={12}>12 · Fat. Convênios</option>
                <option value={19}>19 · Fat. SUS/AIH</option>
                <option value={28}>28 · Controladoria</option>
                <option value={5}>5 · Enf. UTI</option>
              </select>
            </label>
          </div>

          {compareMode ? (
            <div className="flex flex-wrap items-center gap-3 p-2.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded">
              <span className="font-semibold text-violet-700 dark:text-[#A78BFA]">Contexto B:</span>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[var(--text-muted)]">Estab</span>
                <select
                  value={estabB}
                  onChange={(e) => setEstabB(Number(e.target.value))}
                  className="px-2 py-1 font-mono bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                >
                  <option value={1}>1 · HEAL Matriz</option>
                  <option value={2}>2 · HEAL Anexo SUS</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[var(--text-muted)]">Perfil</span>
                <select
                  value={perfilB}
                  onChange={(e) => setPerfilB(Number(e.target.value))}
                  className="px-2 py-1 font-mono bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                >
                  <option value={19}>19 · Fat. SUS/AIH</option>
                  <option value={12}>12 · Fat. Convênios</option>
                  <option value={28}>28 · Controladoria</option>
                  <option value={5}>5 · Enf. UTI</option>
                </select>
              </label>
            </div>
          ) : null}
        </div>
      </div>

      {compareMode ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)]">
              <tr>
                <th className="px-3 py-2.5">Função / Seq</th>
                <th className="px-3 py-2.5">Parâmetro</th>
                <th className="px-3 py-2.5">Valor A (Origem)</th>
                <th className="px-3 py-2.5">Valor B (Origem)</th>
                <th className="px-3 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {compareRows.map((row) => (
                <tr key={`${row.cdFuncao}_${row.nrSequencia}`} className={row.diverges ? 'bg-amber-500/10' : ''}>
                  <td className="px-3 py-2.5 font-mono text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                    F-{row.cdFuncao} · #{row.nrSequencia}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-mono font-semibold text-[var(--text-primary)]">{row.cdParametro}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{row.dsParametro}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    <span className="text-sky-700 dark:text-[#38BDF8] font-semibold">
                      &apos;{row.resA.effectiveValue}&apos;
                    </span>
                    <div className="text-[11px] text-[var(--text-muted)]">{row.resA.winningScopeLabel}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    <span className="text-violet-700 dark:text-[#A78BFA] font-semibold">
                      &apos;{row.resB.effectiveValue}&apos;
                    </span>
                    <div className="text-[11px] text-[var(--text-muted)]">{row.resB.winningScopeLabel}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap">
                    {row.diverges ? (
                      <span className="text-amber-700 dark:text-[#F59E0B]">DIVERGE</span>
                    ) : (
                      <span className="text-emerald-700 dark:text-[#10B981]">IGUAL</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          {singleList.map((p) => (
            <div
              key={p.nrSequencia}
              className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4"
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-mono text-sky-700 dark:text-[#38BDF8]">
                    <Sliders className="w-3.5 h-3.5 inline mr-1" />
                    F-{p.cdFuncao} · Seq {p.nrSequencia} · {p.sourceTable}
                  </div>
                  <div className="text-sm font-semibold text-[var(--text-primary)] mt-0.5">{p.cdParametro}</div>
                  <div className="text-xs text-[var(--text-muted)]">{p.dsParametro}</div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-base font-bold text-emerald-700 dark:text-[#10B981]">
                    &apos;{p.effectiveValue}&apos;
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{p.winningScopeLabel}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
