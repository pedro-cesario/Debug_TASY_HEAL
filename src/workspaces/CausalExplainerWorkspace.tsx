import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  GitCompare,
  Layers,
  Play,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { CausalGraphCanvas } from '../components/CausalGraphCanvas';
import type { CausalNode, CausalStep, CausalTrace } from '../shared/types';

interface CausalExplainerWorkspaceProps {
  traces: CausalTrace[];
  selectedTrace: CausalTrace | null;
  onSelectTrace: (traceId: string) => void;
  onBuildTrace: (input: {
    cdFuncao?: number;
    objectName?: string;
    context: Record<string, unknown>;
  }) => Promise<void>;
  onOpenDiffWithTrace: (traceId: string) => void;
  onInspectPlsql: (owner: string, name: string) => void;
}

type ExplainerTab = 'CHECKLIST' | 'GRAPH' | 'RULES' | 'PARAMS' | 'WARNINGS';

const OUTCOME_LABELS: Record<
  CausalTrace['summary']['outcomeType'],
  { label: string; colorClass: string; borderClass: string }
> = {
  SUCCESS: {
    label: 'EXECUÇÃO LIBERADA',
    colorClass: 'text-emerald-700 dark:text-[#10B981]',
    borderClass: 'border-emerald-500/40',
  },
  BUSINESS_RULE_BLOCK: {
    label: 'BLOQUEIO POR REGRA DE NEGÓCIO',
    colorClass: 'text-red-700 dark:text-[#EF4444]',
    borderClass: 'border-red-500/40',
  },
  EMPTY_RESULT: {
    label: 'RETORNO VAZIO / GTT',
    colorClass: 'text-amber-700 dark:text-[#F59E0B]',
    borderClass: 'border-amber-500/40',
  },
  ERROR: {
    label: 'ERRO DE EXECUÇÃO',
    colorClass: 'text-red-700 dark:text-[#EF4444]',
    borderClass: 'border-red-500/40',
  },
  STATIC_MAP: {
    label: 'MAPA CAUSAL ESTÁTICO',
    colorClass: 'text-sky-700 dark:text-[#38BDF8]',
    borderClass: 'border-sky-500/40',
  },
};

export function CausalExplainerWorkspace({
  traces,
  selectedTrace,
  onSelectTrace,
  onBuildTrace,
  onOpenDiffWithTrace,
  onInspectPlsql,
}: CausalExplainerWorkspaceProps) {
  const [cdFuncao, setCdFuncao] = useState<number>(6001);
  const [objectName, setObjectName] = useState<string>('FECHAR_CONTA_PACIENTE');
  const [cdEstab, setCdEstab] = useState<string>('1');
  const [cdPerfil, setCdPerfil] = useState<string>('12');
  const [cdConvenio, setCdConvenio] = useState<string>('12');
  const [cdSetor, setCdSetor] = useState<string>('4');
  const [nmUsuario, setNmUsuario] = useState<string>('adm');
  const [building, setBuilding] = useState(false);

  const [activeTab, setActiveTab] = useState<ExplainerTab>('CHECKLIST');
  const [selectedStep, setSelectedStep] = useState<CausalStep | null>(null);
  const [selectedGraphNode, setSelectedGraphNode] = useState<CausalNode | null>(null);
  const [ruleFilter, setRuleFilter] = useState<
    'ALL' | 'APPLIED' | 'REJECTED' | 'MATCHED_OVERRIDDEN' | 'INACTIVE_OR_EXPIRED'
  >('ALL');
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({ 'RCC-402': true });

  const handleGenerate = async () => {
    setBuilding(true);
    try {
      await onBuildTrace({
        cdFuncao,
        objectName,
        context: {
          CD_ESTABELECIMENTO: Number(cdEstab) || 1,
          CD_PERFIL: Number(cdPerfil) || 12,
          CD_CONVENIO: Number(cdConvenio) || 12,
          CD_SETOR_ATENDIMENTO: Number(cdSetor) || 4,
          IE_TIPO_ATENDIMENTO: 1,
          NM_USUARIO: nmUsuario || 'adm',
        },
      });
    } finally {
      setBuilding(false);
    }
  };

  const trace = selectedTrace;
  const activeEvidenceStep = selectedStep ?? trace?.steps[0] ?? null;
  const filteredRules = (trace?.rules ?? []).filter((r) => ruleFilter === 'ALL' || r.status === ruleFilter);

  return (
    <div className="space-y-4">
      {/* Barra de Entrada / Seletor de Alvo & Contexto */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[var(--text-secondary)] font-medium whitespace-nowrap">Trace Carregado:</span>
            <select
              value={trace?.traceId ?? ''}
              onChange={(e) => {
                setSelectedStep(null);
                setSelectedGraphNode(null);
                onSelectTrace(e.target.value);
              }}
              className="px-2.5 py-1.5 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] max-w-md focus:outline-none focus:border-[#2563EB]"
            >
              {traces.map((t) => (
                <option key={t.traceId} value={t.traceId}>
                  {t.title} ({t.summary.outcomeType})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={objectName}
              onChange={(e) => {
                const name = e.target.value;
                setObjectName(name);
                if (name === 'FECHAR_CONTA_PACIENTE') setCdFuncao(6001);
                if (name === 'CTB_GERAR_RAZAO') setCdFuncao(4120);
                if (name === 'PEP_VALIDAR_PRESCRICAO') setCdFuncao(2310);
              }}
              className="px-2.5 py-1.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] font-mono"
            >
              <option value="FECHAR_CONTA_PACIENTE">F-6001 · FECHAR_CONTA_PACIENTE</option>
              <option value="CTB_GERAR_RAZAO">F-4120 · CTB_GERAR_RAZAO</option>
              <option value="PEP_VALIDAR_PRESCRICAO">F-2310 · PEP_VALIDAR_PRESCRICAO</option>
            </select>
            <button
              type="button"
              disabled={building}
              onClick={handleGenerate}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {building ? 'Analisando...' : 'Gerar Explicação Causal'}
            </button>
          </div>
        </div>

        {/* Editor Rápido de Chaves de Contexto Tasy */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-[var(--border-hairline)] text-xs">
          {[
            ['CD_ESTABELECIMENTO', cdEstab, setCdEstab],
            ['CD_PERFIL', cdPerfil, setCdPerfil],
            ['CD_CONVENIO', cdConvenio, setCdConvenio],
            ['CD_SETOR_ATENDIMENTO', cdSetor, setCdSetor],
            ['NM_USUARIO', nmUsuario, setNmUsuario],
          ].map(([label, val, setter]) => (
            <label key={label as string} className="block">
              <span className="text-[11px] text-[var(--text-muted)] block mb-1">{label as string}</span>
              <input
                type="text"
                value={val as string}
                onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                className="w-full px-2.5 py-1 font-mono bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
              />
            </label>
          ))}
        </div>
      </div>

      {!trace ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-10 text-center text-sm text-[var(--text-muted)]">
          Selecione um trace acima ou informe o contexto e clique em <strong>Gerar Explicação Causal</strong>.
        </div>
      ) : (
        <>
          {/* Card Executivo de Veredicto */}
          <div
            className={`bg-[var(--bg-surface)] border ${OUTCOME_LABELS[trace.summary.outcomeType].borderClass} rounded-lg p-4`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1 max-w-3xl">
                <div className="flex items-center gap-3 text-xs">
                  <span
                    className={`font-mono font-bold tracking-wide ${
                      OUTCOME_LABELS[trace.summary.outcomeType].colorClass
                    }`}
                  >
                    {OUTCOME_LABELS[trace.summary.outcomeType].label}
                  </span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="font-mono text-[var(--text-secondary)]">{trace.traceId}</span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="text-[var(--text-secondary)]">{trace.mode}</span>
                </div>
                <h2 className="text-base font-semibold text-[var(--text-primary)] leading-snug">
                  {trace.summary.headline}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenDiffWithTrace(trace.traceId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[var(--bg-elevated)] hover:opacity-90 border border-[var(--border-hairline)] text-[var(--text-primary)] rounded whitespace-nowrap"
                >
                  <GitCompare className="w-3.5 h-3.5 text-blue-600 dark:text-[#38BDF8]" />
                  Comparar (Diff A vs B)
                </button>
                <a
                  href={`/api/export/${encodeURIComponent(trace.traceId)}?format=md`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[var(--bg-elevated)] hover:opacity-90 border border-[var(--border-hairline)] text-[var(--text-primary)] rounded whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-blue-600 dark:text-[#38BDF8]" />
                  Exportar .MD
                </a>
                <a
                  href={`/api/export/${encodeURIComponent(trace.traceId)}?format=zip`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Bundle .ZIP
                </a>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 mt-4 pt-3 border-t border-[var(--border-hairline)] text-xs">
              <div>
                <div className="text-[var(--text-muted)]">Parâmetros Resolvidos</div>
                <div className="text-lg font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                  {trace.summary.totalParametersEvaluated}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Regras Aplicadas / Total</div>
                <div className="text-lg font-mono font-semibold text-emerald-700 dark:text-[#10B981] tabular-nums">
                  {trace.summary.appliedRulesCount} / {trace.summary.totalRulesEvaluated}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Objetos PL/SQL</div>
                <div className="text-lg font-mono font-semibold text-violet-700 dark:text-[#A78BFA] tabular-nums">
                  {trace.summary.totalProcedures}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">SQLs Executados</div>
                <div className="text-lg font-mono font-semibold text-cyan-700 dark:text-[#22D3EE] tabular-nums">
                  {trace.summary.totalSqlStatements}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Alertas Técnicos</div>
                <div
                  className={`text-lg font-mono font-semibold tabular-nums ${
                    trace.summary.warnings.length > 0
                      ? 'text-amber-700 dark:text-[#F59E0B]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {trace.summary.warnings.length}
                </div>
              </div>
            </div>
          </div>

          {/* Abas Principais */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg w-fit">
            {(
              [
                ['CHECKLIST', `Checklist Causal (${trace.steps.length})`],
                ['GRAPH', `Grafo Causal (${trace.nodes.length})`],
                ['RULES', `Matriz de Regras (${trace.rules.length})`],
                ['PARAMS', `Parâmetros (${trace.parameters.length})`],
                ['WARNINGS', `Alertas Estruturais (${trace.summary.warnings.length})`],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tabId
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Aba 1: Checklist Causal Passo a Passo */}
          {activeTab === 'CHECKLIST' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg divide-y divide-[var(--border-hairline)]">
                {trace.steps.map((step) => {
                  const isActive = activeEvidenceStep?.order === step.order;
                  return (
                    <button
                      key={step.order}
                      type="button"
                      onClick={() => setSelectedStep(step)}
                      className={`w-full text-left px-4 py-3 transition-colors ${
                        isActive ? 'bg-[#2563EB]/10 dark:bg-[#2563EB]/15' : 'hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-[11px] font-mono text-blue-700 dark:text-[#38BDF8] mb-0.5">
                        <span className="tabular-nums font-semibold">Passo {step.order}</span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span>{step.category}</span>
                      </div>
                      <div className="text-xs font-semibold text-[var(--text-primary)]">{step.title}</div>
                      <div className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                        {step.explanation}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Evidência do Passo {activeEvidenceStep?.order ?? '-'}
                  </span>
                  {trace.plsqlObjects[0] ? (
                    <button
                      type="button"
                      onClick={() =>
                        onInspectPlsql(trace.plsqlObjects[0].owner, trace.plsqlObjects[0].objectName)
                      }
                      className="text-xs text-blue-700 dark:text-[#38BDF8] hover:underline whitespace-nowrap"
                    >
                      Abrir {trace.plsqlObjects[0].objectName} →
                    </button>
                  ) : null}
                </div>
                <pre className="p-3 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded font-mono text-[11px] text-[var(--text-primary)] overflow-auto max-h-[420px]">
                  {JSON.stringify(activeEvidenceStep?.evidence ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          ) : null}

          {/* Aba 2: Grafo Causal Interativo */}
          {activeTab === 'GRAPH' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className={selectedGraphNode ? 'lg:col-span-8' : 'lg:col-span-12'}>
                <CausalGraphCanvas
                  nodes={trace.nodes}
                  edges={trace.edges}
                  selectedNodeId={selectedGraphNode?.id}
                  onSelectNode={(n) => setSelectedGraphNode(n)}
                />
              </div>
              {selectedGraphNode ? (
                <div className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                    <div>
                      <div className="text-[11px] font-mono text-blue-700 dark:text-[#38BDF8]">
                        {selectedGraphNode.type}
                      </div>
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {selectedGraphNode.label}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedGraphNode(null)}
                      className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Fechar
                    </button>
                  </div>
                  {selectedGraphNode.sourceRef ? (
                    <button
                      type="button"
                      onClick={() =>
                        onInspectPlsql(
                          selectedGraphNode.sourceRef!.owner,
                          selectedGraphNode.sourceRef!.objectName
                        )
                      }
                      className="w-full px-3 py-1.5 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded"
                    >
                      Inspecionar Código Fonte ({selectedGraphNode.sourceRef.objectName})
                    </button>
                  ) : null}
                  <pre className="p-3 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded font-mono text-[11px] text-[var(--text-secondary)] overflow-auto max-h-80">
                    {JSON.stringify(selectedGraphNode.details, null, 2)}
                  </pre>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Aba 3: Matriz de Regras Avaliadas */}
          {activeTab === 'RULES' ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)]">
                <div className="flex items-center gap-1 p-0.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded">
                  {(
                    [
                      ['ALL', 'Todas'],
                      ['APPLIED', 'Aplicadas'],
                      ['MATCHED_OVERRIDDEN', 'Preteridas'],
                      ['REJECTED', 'Descartadas'],
                      ['INACTIVE_OR_EXPIRED', 'Inativas'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRuleFilter(id)}
                      className={`px-2.5 py-1 text-xs rounded whitespace-nowrap ${
                        ruleFilter === id
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-[var(--text-muted)]">
                  Clique em qualquer regra para inspecionar a avaliação critério a critério
                </span>
              </div>

              <div className="divide-y divide-[var(--border-hairline)]">
                {filteredRules.map((rule) => {
                  const isExpanded = Boolean(expandedRules[rule.ruleId]);
                  const statusColor =
                    rule.status === 'APPLIED'
                      ? 'text-emerald-700 dark:text-[#10B981]'
                      : rule.status === 'REJECTED'
                        ? 'text-red-700 dark:text-[#EF4444]'
                        : 'text-amber-700 dark:text-[#F59E0B]';

                  return (
                    <div key={rule.ruleId}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRules((prev) => ({ ...prev, [rule.ruleId]: !prev[rule.ruleId] }))
                        }
                        className="w-full px-4 py-3 flex items-center justify-between gap-4 text-left hover:bg-[var(--bg-elevated)]/60 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                              {rule.ruleName}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              {rule.ruleTable} · Ordem {rule.priorityOrder} · {rule.summaryReason}
                            </div>
                          </div>
                        </div>
                        <span className={`text-xs font-mono font-semibold shrink-0 ${statusColor}`}>
                          {rule.status}
                        </span>
                      </button>

                      {isExpanded ? (
                        <div className="px-4 pb-4 pt-1 bg-[var(--bg-inset)]">
                          <table className="w-full text-left text-xs border border-[var(--border-hairline)]">
                            <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)]">
                              <tr>
                                <th className="px-3 py-1.5">Critério / Coluna</th>
                                <th className="px-3 py-1.5">Valor Configurado</th>
                                <th className="px-3 py-1.5">Valor Real no Contexto</th>
                                <th className="px-3 py-1.5">Status</th>
                                <th className="px-3 py-1.5">Diagnóstico</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-hairline)]">
                              {rule.criteria.map((c) => (
                                <tr key={c.columnName}>
                                  <td className="px-3 py-1.5 font-mono text-[var(--text-primary)]">{c.columnName}</td>
                                  <td className="px-3 py-1.5 font-mono text-[var(--text-secondary)]">
                                    {c.configuredValue}
                                  </td>
                                  <td className="px-3 py-1.5 font-mono text-sky-700 dark:text-[#38BDF8]">
                                    {c.actualValue}
                                  </td>
                                  <td className="px-3 py-1.5 font-mono font-semibold">
                                    {c.status === 'MATCH' ? (
                                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-[#10B981]">
                                        <CheckCircle2 className="w-3.5 h-3.5" /> MATCH
                                      </span>
                                    ) : c.status === 'FAIL' ? (
                                      <span className="inline-flex items-center gap-1 text-red-700 dark:text-[#EF4444]">
                                        <XCircle className="w-3.5 h-3.5" /> FAIL
                                      </span>
                                    ) : (
                                      <span className="text-[var(--text-muted)]">WILDCARD</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-[var(--text-secondary)]">{c.reason}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Aba 4: Pilha de Parâmetros Resolvidos */}
          {activeTab === 'PARAMS' ? (
            <div className="space-y-3">
              {trace.parameters.map((param) => (
                <div
                  key={param.nrSequencia}
                  className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <span className="text-xs font-mono text-sky-700 dark:text-[#38BDF8]">
                        Seq {param.nrSequencia} · Função {param.cdFuncao}
                      </span>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">{param.cdParametro}</h3>
                      <p className="text-xs text-[var(--text-muted)]">{param.dsParametro}</p>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-xs text-[var(--text-muted)]">Valor Efetivo Aplicado</div>
                      <div className="text-base font-bold text-emerald-700 dark:text-[#10B981]">
                        &apos;{param.effectiveValue}&apos;{' '}
                        <span className="text-xs font-normal text-[var(--text-secondary)]">
                          ({param.winningLevel})
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-[var(--border-hairline)]">
                    {param.overrideStack.map((lvl) => (
                      <div
                        key={`${lvl.level}_${lvl.scopeId}`}
                        className={`p-2 rounded border text-xs ${
                          lvl.isWinner
                            ? 'bg-emerald-500/10 border-emerald-500/50 text-[var(--text-primary)]'
                            : 'bg-[var(--bg-inset)] border-[var(--border-hairline)] text-[var(--text-muted)]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span>{lvl.level}</span>
                          {lvl.isWinner ? (
                            <span className="text-emerald-700 dark:text-[#10B981] font-semibold">VENCEDOR</span>
                          ) : null}
                        </div>
                        <div className="truncate mt-0.5">{lvl.scopeLabel}</div>
                        <div className="font-mono font-semibold mt-1 text-[var(--text-primary)]">
                          Valor: &apos;{lvl.value}&apos;
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Aba 5: Alertas Estruturais */}
          {activeTab === 'WARNINGS' ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg divide-y divide-[var(--border-hairline)]">
              {trace.summary.warnings.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)] flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-600 dark:text-[#10B981]" />
                  Nenhuma armadilha estrutural (GTT, TRUNCATE, SQL dinâmico ou objeto INVALID) detectada nesta execução.
                </div>
              ) : (
                trace.summary.warnings.map((w, idx) => (
                  <div key={idx} className="px-4 py-3 flex items-start gap-3 text-xs">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-[#F59E0B] shrink-0 mt-0.5" />
                    <span className="text-[var(--text-primary)] leading-relaxed">{w}</span>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
