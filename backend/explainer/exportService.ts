import * as archiverPkg from 'archiver';
import type { Archiver } from 'archiver';
import type { Response } from 'express';
import type { CausalTrace } from '../../src/shared/types.js';

const ZipArchive = (
  archiverPkg as unknown as {
    ZipArchive: new (options?: { zlib?: { level?: number } }) => Archiver;
  }
).ZipArchive;

export function renderTraceMarkdown(trace: CausalTrace): string {
  const lines: string[] = [];
  lines.push(`# Relatório de Auditoria Causal — Debug_TASY HEAL`);
  lines.push('');
  lines.push(`- **Trace ID:** \`${trace.traceId}\``);
  lines.push(`- **Título:** ${trace.title}`);
  lines.push(`- **Data/Hora:** ${trace.createdAt}`);
  lines.push(`- **Desfecho:** \`${trace.summary.outcomeType}\` — ${trace.summary.headline}`);
  lines.push('');
  lines.push(`## 1. Contexto Investigado`);
  lines.push('```json');
  lines.push(JSON.stringify(trace.context, null, 2));
  lines.push('```');
  lines.push('');
  lines.push(`## 2. Grafo Causal (Mermaid)`);
  lines.push('```mermaid');
  lines.push('flowchart LR');
  for (const edge of trace.edges) {
    const safeFrom = edge.from.replace(/[^a-zA-Z0-9_]/g, '_');
    const safeTo = edge.to.replace(/[^a-zA-Z0-9_]/g, '_');
    const fromNode = trace.nodes.find((n) => n.id === edge.from);
    const toNode = trace.nodes.find((n) => n.id === edge.to);
    const fLabel = (fromNode?.label ?? edge.from).replace(/"/g, "'");
    const tLabel = (toNode?.label ?? edge.to).replace(/"/g, "'");
    lines.push(`  ${safeFrom}["${fLabel}"] -->|${edge.relation}| ${safeTo}["${tLabel}"]`);
  }
  lines.push('```');
  lines.push('');
  lines.push(`## 3. Checklist Causal Passo a Passo`);
  for (const s of trace.steps) {
    lines.push(`${s.order}. **[${s.category}] ${s.title}** — ${s.explanation}`);
  }
  lines.push('');
  lines.push(`## 4. Parâmetros Resolvidos (${trace.parameters.length})`);
  lines.push(`| Seq | Parâmetro | Função | Valor Efetivo | Nível Vencedor | Padrão |`);
  lines.push(`| ---: | --- | ---: | --- | --- | --- |`);
  for (const p of trace.parameters) {
    lines.push(
      `| ${p.nrSequencia} | ${p.cdParametro} | ${p.cdFuncao} | \`${p.effectiveValue}\` | ${p.winningScopeLabel} | \`${p.defaultValue}\` |`
    );
  }
  lines.push('');
  lines.push(`## 5. Matriz de Regras Avaliadas (${trace.rules.length})`);
  lines.push(`| Regra | Tabela | Ordem | Status | Motivo |`);
  lines.push(`| --- | --- | ---: | --- | --- |`);
  for (const r of trace.rules) {
    lines.push(`| ${r.ruleName} | ${r.ruleTable} | ${r.priorityOrder} | **${r.status}** | ${r.summaryReason} |`);
  }
  lines.push('');
  if (trace.summary.warnings.length > 0) {
    lines.push(`## 6. Alertas Estruturais & Armadilhas Tasy`);
    for (const w of trace.summary.warnings) {
      lines.push(`- ${w}`);
    }
    lines.push('');
  }
  lines.push(`## 7. SQLs Capturados (${trace.sqlStatements.length})`);
  for (const sql of trace.sqlStatements) {
    lines.push(`### SQL_ID \`${sql.sqlId}\` (${sql.rowsProcessed} linhas · ${sql.elapsedTimeMs}ms)`);
    lines.push('```sql');
    lines.push(sql.sqlWithBinds);
    lines.push('```');
  }

  return lines.join('\n');
}

export async function streamTraceZipBundle(trace: CausalTrace, res: Response): Promise<void> {
  const safeId = trace.traceId.replace(/[^a-zA-Z0-9_-]/g, '_');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="debug_tasy_${safeId}.zip"`);

  const archive = new ZipArchive({ zlib: { level: 9 } });
  archive.on('error', (err) => {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.end();
    }
  });
  archive.pipe(res);

  archive.append(renderTraceMarkdown(trace), { name: `relatorio_causal_${safeId}.md` });
  archive.append(JSON.stringify(trace, null, 2), { name: `causal_trace_${safeId}.json` });

  for (const obj of trace.plsqlObjects) {
    archive.append(obj.sourceLines.join('\n'), {
      name: `plsql_sources/${obj.owner}_${obj.objectName}.sql`,
    });
  }

  await archive.finalize();
}
