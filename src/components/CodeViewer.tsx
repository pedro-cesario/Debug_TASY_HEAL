import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import type { PlsqlStructuralAnnotation } from '../shared/types';

interface CodeViewerProps {
  lines: string[];
  annotations?: PlsqlStructuralAnnotation[];
  highlightedLine?: number | null;
  onSelectLine?: (line: number) => void;
  title?: string;
  maxHeightClass?: string;
}

const SQL_KEYWORDS =
  /\b(PROCEDURE|FUNCTION|PACKAGE|BODY|IS|AS|BEGIN|END|IF|ELSIF|ELSE|THEN|CASE|WHEN|FOR|LOOP|CURSOR|SELECT|FROM|WHERE|AND|OR|JOIN|ON|INSERT|INTO|VALUES|UPDATE|SET|DELETE|RETURN|RAISE_APPLICATION_ERROR|EXECUTE|IMMEDIATE|USING|TRUNCATE|TABLE|ORDER|BY|GROUP|NVL|NULL|IN|OUT|NUMBER|VARCHAR2|DATE|SYSDATE)\b/g;

function highlightCodeLine(text: string) {
  const commentIdx = text.indexOf('--');
  const codePart = commentIdx >= 0 ? text.slice(0, commentIdx) : text;
  const commentPart = commentIdx >= 0 ? text.slice(commentIdx) : '';

  const tokens = codePart.split(SQL_KEYWORDS);
  return (
    <>
      {tokens.map((part, idx) => {
        if (!part) return null;
        if (SQL_KEYWORDS.test(part)) {
          SQL_KEYWORDS.lastIndex = 0;
          return (
            <span key={idx} className="text-blue-700 dark:text-[#60A5FA] font-medium">
              {part}
            </span>
          );
        }
        if (/^'[^']*'$/.test(part.trim())) {
          return (
            <span key={idx} className="text-emerald-700 dark:text-[#34D399]">
              {part}
            </span>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
      {commentPart ? <span className="text-slate-500 dark:text-[#64748B] italic">{commentPart}</span> : null}
    </>
  );
}

export function CodeViewer({
  lines,
  annotations = [],
  highlightedLine,
  onSelectLine,
  title,
  maxHeightClass = 'max-h-[520px]',
}: CodeViewerProps) {
  const [copied, setCopied] = useState(false);

  const annByLine = new Map<number, PlsqlStructuralAnnotation[]>();
  for (const ann of annotations) {
    const existing = annByLine.get(ann.line) ?? [];
    existing.push(ann);
    annByLine.set(ann.line, existing);
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="border border-[var(--border-hairline)] bg-[var(--bg-inset)] dark:bg-[#0B1220] rounded-lg overflow-hidden">
      {title ? (
        <div className="flex items-center justify-between px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]">
          <span className="text-xs font-mono text-[var(--text-secondary)] truncate">{title}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-elevated)] border border-[var(--border-hairline)] rounded transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#10B981]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copied ? 'Copiado' : 'Copiar código'}
          </button>
        </div>
      ) : null}

      <div className={`overflow-auto font-mono text-[12px] leading-5 ${maxHeightClass}`}>
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((lineText, idx) => {
              const lineNum = idx + 1;
              const lineAnns = annByLine.get(lineNum) ?? [];
              const isSelected = highlightedLine === lineNum;
              const hasCritical = lineAnns.some((a) => a.severity === 'CRITICAL');
              const hasWarning = lineAnns.some((a) => a.severity === 'WARNING');
              const hasInfo = lineAnns.length > 0 && !hasCritical && !hasWarning;

              const rowBg = isSelected
                ? 'bg-[#2563EB]/15 dark:bg-[#2563EB]/20'
                : hasCritical
                  ? 'bg-red-500/10'
                  : hasWarning
                    ? 'bg-amber-500/10'
                    : 'hover:bg-[var(--bg-elevated)]/60';

              const markerLabel = hasCritical
                ? 'CRÍTICO'
                : hasWarning
                  ? lineAnns[0]?.kind === 'GTT_TRAP'
                    ? 'GTT'
                    : 'ALERTA'
                  : hasInfo
                    ? lineAnns[0]?.kind === 'PARAMETER_READ'
                      ? 'PARAM'
                      : lineAnns[0]?.kind === 'RULE_QUERY'
                        ? 'REGRA'
                        : lineAnns[0]?.kind === 'DECISION_BRANCH'
                          ? 'IF'
                          : 'SQL'
                    : '';

              return (
                <tr
                  key={lineNum}
                  onClick={() => onSelectLine?.(lineNum)}
                  className={`${rowBg} ${onSelectLine ? 'cursor-pointer' : ''} transition-colors`}
                >
                  <td className="w-11 select-none px-2.5 py-0.5 text-right text-[var(--text-muted)] border-r border-[var(--border-hairline)] tabular-nums">
                    {lineNum}
                  </td>
                  <td className="w-16 select-none px-2 py-0.5 text-[10px] font-semibold tracking-wide border-r border-[var(--border-hairline)] whitespace-nowrap">
                    {markerLabel ? (
                      <span
                        className={
                          hasCritical
                            ? 'text-red-700 dark:text-[#F87171]'
                            : hasWarning
                              ? 'text-amber-700 dark:text-[#FBBF24]'
                              : 'text-sky-700 dark:text-[#38BDF8]'
                        }
                      >
                        {markerLabel}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-0.5 text-[var(--text-primary)] whitespace-pre">
                    {highlightCodeLine(lineText)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
