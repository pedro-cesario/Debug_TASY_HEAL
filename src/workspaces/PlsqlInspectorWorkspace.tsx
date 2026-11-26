import { AlertTriangle, ChevronRight, Code2, Database, Play, Search, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CodeViewer } from '../components/CodeViewer';
import { api } from '../lib/api';
import type {
  AnalyzedPlsqlObject,
  PlsqlDependencyNode,
  SelectPreviewResult,
  SourceSearchHit,
} from '../shared/types';

interface PlsqlInspectorWorkspaceProps {
  initialOwner?: string;
  initialObjectName?: string;
}

function DependencyTreeBranch({
  node,
  onSelectObject,
}: {
  node: PlsqlDependencyNode;
  onSelectObject: (owner: string, name: string) => void;
}) {
  const isPlsql = ['PROCEDURE', 'FUNCTION', 'PACKAGE', 'PACKAGE BODY'].includes(node.type);
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={() => isPlsql && onSelectObject(node.owner, node.name)}
        style={{ paddingLeft: `${node.depth * 14 + 8}px` }}
        className={`w-full flex items-center justify-between gap-2 py-1 pr-2 text-left text-xs rounded ${
          isPlsql ? 'hover:bg-[var(--bg-elevated)] cursor-pointer' : 'cursor-default'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <ChevronRight className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
          <span className="font-mono text-[var(--text-primary)] truncate">{node.name}</span>
        </span>
        <span className="text-[10px] font-mono shrink-0">
          {node.status === 'INVALID' ? (
            <span className="text-red-700 dark:text-[#EF4444]">INVALID</span>
          ) : node.isGtt ? (
            <span className="text-amber-700 dark:text-[#F59E0B]">GTT</span>
          ) : (
            <span className="text-[var(--text-muted)]">{node.type}</span>
          )}
        </span>
      </button>
      {node.children.map((child, idx) => (
        <DependencyTreeBranch
          key={`${child.owner}_${child.name}_${idx}`}
          node={child}
          onSelectObject={onSelectObject}
        />
      ))}
    </div>
  );
}

export function PlsqlInspectorWorkspace({
  initialOwner = 'TASY',
  initialObjectName = 'FECHAR_CONTA_PACIENTE',
}: PlsqlInspectorWorkspaceProps) {
  const [inspectableList, setInspectableList] = useState<
    Array<{ owner: string; objectName: string; objectType: string; cdFuncao?: number }>
  >([]);
  const [selectedObjKey, setSelectedObjKey] = useState(`${initialOwner}.${initialObjectName}`);
  const [analyzed, setAnalyzed] = useState<AnalyzedPlsqlObject | null>(null);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);

  const [sourcePattern, setSourcePattern] = useState('');
  const [searchHits, setSearchHits] = useState<SourceSearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const [rightTab, setRightTab] = useState<'OUTLINE' | 'VIEWS_TRIGGERS' | 'SELECT_PREVIEW'>('OUTLINE');
  const [previewSql, setPreviewSql] = useState(
    `SELECT nr_sequencia, ds_regra, cd_convenio, cd_estabelecimento, ie_exige_guia_autorizacao, nr_ordem, ie_situacao\n  FROM TASY.REGRA_CONSISTENCIA_CONTA\n WHERE ie_situacao = 'A'\n ORDER BY nr_ordem`
  );
  const [previewResult, setPreviewResult] = useState<SelectPreviewResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [runningPreview, setRunningPreview] = useState(false);

  useEffect(() => {
    api.listInspectableObjects().then((r) => setInspectableList(r.objects)).catch(() => {});
  }, []);

  const loadObject = async (owner: string, name: string, targetLine?: number) => {
    setSelectedObjKey(`${owner}.${name}`);
    setHighlightedLine(targetLine ?? null);
    try {
      const data = await api.inspectObject(owner, name);
      setAnalyzed(data);
    } catch {
      setAnalyzed(null);
    }
  };

  useEffect(() => {
    loadObject(initialOwner, initialObjectName);
  }, [initialOwner, initialObjectName]);

  const handleGlobalSearch = async () => {
    if (!sourcePattern.trim()) {
      setSearchHits([]);
      return;
    }
    setSearching(true);
    try {
      const res = await api.searchSource(sourcePattern);
      setSearchHits(res.hits);
    } finally {
      setSearching(false);
    }
  };

  const handleRunSelectPreview = async () => {
    setRunningPreview(true);
    setPreviewError(null);
    try {
      const res = await api.runSelectPreview(previewSql);
      setPreviewResult(res);
    } catch (err) {
      setPreviewResult(null);
      setPreviewError(err instanceof Error ? err.message : 'Erro ao executar SELECT Preview');
    } finally {
      setRunningPreview(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra Superior */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <Code2 className="w-4 h-4 text-violet-700 dark:text-[#A78BFA]" />
            <span className="text-[var(--text-secondary)] font-medium">Objeto PL/SQL:</span>
            <select
              value={selectedObjKey}
              onChange={(e) => {
                const [ow, nm] = e.target.value.split('.');
                if (ow && nm) loadObject(ow, nm);
              }}
              className="px-2.5 py-1.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded font-mono text-xs text-[var(--text-primary)]"
            >
              {inspectableList.map((o) => (
                <option key={`${o.owner}.${o.objectName}`} value={`${o.owner}.${o.objectName}`}>
                  {o.owner}.{o.objectName} ({o.objectType}
                  {o.cdFuncao ? ` · F-${o.cdFuncao}` : ''})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 flex-1 max-w-xl">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-2" />
              <input
                type="text"
                value={sourcePattern}
                onChange={(e) => setSourcePattern(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleGlobalSearch()}
                placeholder="Busca regex global em ALL_SOURCE (ex: W_CTB_RAZAO, REGRA_*, OBTER_VALOR)..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <button
              type="button"
              onClick={handleGlobalSearch}
              disabled={searching}
              className="px-3 py-1.5 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded whitespace-nowrap shrink-0"
            >
              {searching ? 'Buscando...' : 'Buscar ALL_SOURCE'}
            </button>
          </div>
        </div>

        {searchHits.length > 0 ? (
          <div className="pt-2 border-t border-[var(--border-hairline)] max-h-40 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {searchHits.map((hit, idx) => (
              <button
                key={`${hit.objectName}_${hit.line}_${idx}`}
                type="button"
                onClick={() => loadObject(hit.owner, hit.objectName, hit.line)}
                className="w-full py-1.5 px-2 text-left hover:bg-[var(--bg-elevated)] flex items-center justify-between gap-4 text-xs"
              >
                <span className="font-mono text-blue-700 dark:text-[#38BDF8] shrink-0">
                  {hit.owner}.{hit.objectName}:{hit.line}
                </span>
                <span className="font-mono text-[var(--text-secondary)] truncate flex-1">{hit.lineText.trim()}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {analyzed ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Árvore Recursiva de Dependências */}
          <div className="lg:col-span-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-3 space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)] border-b border-[var(--border-hairline)] pb-2 flex items-center justify-between">
              <span>Dependências (ALL_DEPENDENCIES)</span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">{analyzed.status}</span>
            </div>
            <div className="max-h-[520px] overflow-y-auto">
              <DependencyTreeBranch node={analyzed.dependencies} onSelectObject={(ow, nm) => loadObject(ow, nm)} />
            </div>
          </div>

          {/* Código Fonte */}
          <div className="lg:col-span-5">
            <CodeViewer
              lines={analyzed.sourceLines}
              annotations={analyzed.annotations}
              highlightedLine={highlightedLine}
              onSelectLine={(ln) => setHighlightedLine(ln)}
              title={`${analyzed.owner}.${analyzed.objectName} (${analyzed.objectType}) · ${analyzed.sourceLines.length} linhas`}
            />
          </div>

          {/* Outline, Views/Triggers & Preview SELECT */}
          <div className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg overflow-hidden flex flex-col">
            <div className="flex items-center gap-1 p-1.5 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)]">
              {(
                [
                  ['OUTLINE', 'Outline'],
                  ['VIEWS_TRIGGERS', 'Views & Triggers'],
                  ['SELECT_PREVIEW', 'Preview SELECT'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setRightTab(tabId)}
                  className={`flex-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    rightTab === tabId
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="p-3 overflow-y-auto max-h-[520px] space-y-3 text-xs">
              {rightTab === 'OUTLINE' ? (
                <>
                  {analyzed.gttWarnings.length > 0 || analyzed.invalidDependencies.length > 0 ? (
                    <div className="p-2.5 bg-amber-500/10 border border-amber-500/40 rounded space-y-1">
                      <div className="font-semibold text-amber-700 dark:text-[#FBBF24] flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Alertas Estruturais Detectados
                      </div>
                      {analyzed.gttWarnings.map((w, i) => (
                        <div key={i} className="text-[11px] text-[var(--text-primary)]">
                          · {w}
                        </div>
                      ))}
                      {analyzed.invalidDependencies.map((inv, i) => (
                        <div key={i} className="text-[11px] text-red-700 dark:text-[#F87171]">
                          · Objeto INVALID: {inv}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div>
                    <div className="font-semibold text-[var(--text-secondary)] mb-1.5">
                      Assinatura ({analyzed.arguments.length} parâmetros)
                    </div>
                    <div className="space-y-1 font-mono text-[11px]">
                      {analyzed.arguments.map((arg) => (
                        <div
                          key={arg.argumentName}
                          className="flex items-center justify-between px-2 py-1 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded"
                        >
                          <span className="text-[var(--text-primary)]">{arg.argumentName}</span>
                          <span className="text-sky-700 dark:text-[#38BDF8]">
                            {arg.inOut} · {arg.dataType}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="font-semibold text-[var(--text-secondary)] mb-1.5">
                      Tabelas Lidas vs Gravadas
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                      <div className="p-2 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded">
                        <div className="text-[var(--text-muted)] mb-1">Leitura</div>
                        {analyzed.tablesRead.map((t) => (
                          <div key={t} className="text-emerald-700 dark:text-[#34D399] truncate">
                            {t}
                          </div>
                        ))}
                      </div>
                      <div className="p-2 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded">
                        <div className="text-[var(--text-muted)] mb-1">Escrita</div>
                        {analyzed.tablesWritten.length === 0 ? (
                          <div className="text-[var(--text-muted)]">Nenhuma</div>
                        ) : (
                          analyzed.tablesWritten.map((t) => (
                            <div key={t} className="text-amber-700 dark:text-[#FBBF24] truncate">
                              {t}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="font-semibold text-[var(--text-secondary)] mb-1.5">
                      Anotações do Código ({analyzed.annotations.length})
                    </div>
                    <div className="space-y-1">
                      {analyzed.annotations.map((ann, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setHighlightedLine(ann.line)}
                          className="w-full text-left px-2.5 py-1.5 bg-[var(--bg-inset)] hover:bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded transition-colors"
                        >
                          <div className="flex items-center justify-between font-mono text-[11px]">
                            <span className="text-blue-700 dark:text-[#38BDF8]">{ann.summary}</span>
                            <span className="text-[var(--text-muted)]">L{ann.line}</span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{ann.detail}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : null}

              {rightTab === 'VIEWS_TRIGGERS' ? (
                <div className="space-y-3">
                  <div>
                    <div className="font-semibold text-[var(--text-secondary)] mb-1.5">
                      Triggers Acopladas ({analyzed.triggersTouched.length})
                    </div>
                    {analyzed.triggersTouched.length === 0 ? (
                      <div className="text-[var(--text-muted)]">Nenhuma trigger acoplada às tabelas gravadas.</div>
                    ) : (
                      analyzed.triggersTouched.map((trg) => (
                        <div
                          key={trg.triggerName}
                          className="p-2.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded space-y-1.5"
                        >
                          <div className="flex items-center justify-between font-mono text-[11px]">
                            <span className="text-amber-700 dark:text-[#FBBF24] font-semibold">
                              {trg.triggerName}
                            </span>
                            <span className="text-emerald-700 dark:text-[#10B981]">{trg.status}</span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {trg.triggerType} {trg.triggeringEvent} em {trg.tableName}
                          </div>
                          <pre className="text-[11px] font-mono text-[var(--text-primary)] overflow-x-auto">
                            {trg.bodySnippet}
                          </pre>
                        </div>
                      ))
                    )}
                  </div>

                  <div>
                    <div className="font-semibold text-[var(--text-secondary)] mb-1.5">
                      Expansão de Views ({analyzed.viewsExpanded.length})
                    </div>
                    {analyzed.viewsExpanded.length === 0 ? (
                      <div className="text-[var(--text-muted)]">Nenhuma view expandida neste objeto.</div>
                    ) : (
                      analyzed.viewsExpanded.map((v) => (
                        <div
                          key={v.viewName}
                          className="p-2.5 bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded space-y-1.5"
                        >
                          <div className="font-mono text-[11px] text-violet-700 dark:text-[#A78BFA] font-semibold">
                            {v.viewName}
                          </div>
                          <pre className="text-[11px] font-mono text-[var(--text-primary)] overflow-x-auto whitespace-pre-wrap">
                            {v.sqlText}
                          </pre>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : null}

              {rightTab === 'SELECT_PREVIEW' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-emerald-700 dark:text-[#10B981]">
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Guarda Read-Only ativa (apenas SELECT, máx 200 linhas)
                    </span>
                  </div>
                  <textarea
                    rows={5}
                    value={previewSql}
                    onChange={(e) => setPreviewSql(e.target.value)}
                    className="w-full p-2.5 font-mono text-[11px] bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] focus:outline-none focus:border-[#2563EB]"
                  />
                  <button
                    type="button"
                    disabled={runningPreview}
                    onClick={handleRunSelectPreview}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {runningPreview ? 'Executando...' : 'Executar Preview SELECT'}
                  </button>

                  {previewError ? (
                    <div className="p-2.5 bg-red-500/10 border border-red-500/40 rounded text-red-700 dark:text-[#F87171]">
                      {previewError}
                    </div>
                  ) : null}

                  {previewResult ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
                        <span>{previewResult.rowCount} linha(s)</span>
                        <span>
                          {previewResult.durationMs}ms · {previewResult.mode}
                        </span>
                      </div>
                      <div className="border border-[var(--border-hairline)] rounded overflow-x-auto bg-[var(--bg-inset)]">
                        <table className="w-full text-left font-mono text-[11px]">
                          <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)]">
                            <tr>
                              {previewResult.columns.map((col) => (
                                <th key={col} className="px-2 py-1.5 whitespace-nowrap">
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-hairline)]">
                            {previewResult.rows.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={previewResult.columns.length}
                                  className="px-2 py-3 text-center text-[var(--text-muted)]"
                                >
                                  0 registros retornados.
                                </td>
                              </tr>
                            ) : (
                              previewResult.rows.map((r, i) => (
                                <tr key={i}>
                                  {previewResult.columns.map((col) => (
                                    <td
                                      key={col}
                                      className="px-2 py-1 text-[var(--text-primary)] whitespace-nowrap"
                                    >
                                      {r[col] === null || r[col] === undefined ? 'NULL' : String(r[col])}
                                    </td>
                                  ))}
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg p-8 text-center text-xs text-[var(--text-muted)]">
          <Database className="w-5 h-5 mx-auto mb-2" />
          Selecione um objeto PL/SQL acima para inspecionar o código-fonte e dependências.
        </div>
      )}
    </div>
  );
}
