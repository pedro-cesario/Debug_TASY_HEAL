import dagre from 'dagre';
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useMemo, useState } from 'react';
import type { CausalEdge, CausalNode } from '../shared/types';

interface CausalGraphCanvasProps {
  nodes: CausalNode[];
  edges: CausalEdge[];
  onSelectNode: (node: CausalNode) => void;
  selectedNodeId?: string | null;
}

const NODE_TYPE_TEXT_CLASSES: Record<CausalNode['type'], string> = {
  HTTP_REQUEST: 'text-blue-700 dark:text-[#60A5FA]',
  FUNCTION: 'text-blue-700 dark:text-[#3B82F6]',
  PARAMETER: 'text-sky-700 dark:text-[#38BDF8]',
  RULE: 'text-emerald-700 dark:text-[#34D399]',
  PROCEDURE: 'text-violet-700 dark:text-[#A78BFA]',
  TRIGGER: 'text-amber-700 dark:text-[#FBBF24]',
  VIEW: 'text-violet-700 dark:text-[#A78BFA]',
  SQL: 'text-cyan-700 dark:text-[#22D3EE]',
  GTT: 'text-amber-700 dark:text-[#FBBF24]',
  DECISION_BRANCH: 'text-violet-700 dark:text-[#A78BFA]',
  RESULT: 'text-emerald-700 dark:text-[#34D399]',
  WARNING: 'text-amber-700 dark:text-[#FBBF24]',
};

const NODE_TYPE_COLORS: Record<CausalNode['type'], string> = {
  HTTP_REQUEST: '#2563EB',
  FUNCTION: '#2563EB',
  PARAMETER: '#0284C7',
  RULE: '#059669',
  PROCEDURE: '#7C3AED',
  TRIGGER: '#D97706',
  VIEW: '#7C3AED',
  SQL: '#0891B2',
  GTT: '#D97706',
  DECISION_BRANCH: '#7C3AED',
  RESULT: '#059669',
  WARNING: '#D97706',
};

const STATUS_LABEL_MAP: Record<CausalNode['status'], { text: string; colorClass: string }> = {
  APPLIED: { text: 'APLICADA', colorClass: 'text-emerald-700 dark:text-[#10B981]' },
  REJECTED: { text: 'DESCARTADA', colorClass: 'text-red-700 dark:text-[#EF4444]' },
  OVERRIDDEN: { text: 'SOBRESCRITO', colorClass: 'text-amber-700 dark:text-[#F59E0B]' },
  EXECUTED: { text: 'EXECUTADO', colorClass: 'text-sky-700 dark:text-[#38BDF8]' },
  ERROR: { text: 'BLOQUEIO', colorClass: 'text-red-700 dark:text-[#EF4444]' },
  WARNING: { text: 'ALERTA', colorClass: 'text-amber-700 dark:text-[#F59E0B]' },
};

function CausalCustomNode({ data, selected }: NodeProps) {
  const nodeData = data as { causal: CausalNode };
  const c = nodeData.causal;
  const typeClass = NODE_TYPE_TEXT_CLASSES[c.type] ?? 'text-blue-700 dark:text-[#3B82F6]';
  const statusInfo = STATUS_LABEL_MAP[c.status];
  const isRejected = c.status === 'REJECTED';

  return (
    <div
      className={`w-[252px] rounded-md bg-[var(--bg-surface)] px-3 py-2.5 text-left transition-colors ${
        selected
          ? 'border border-[#2563EB] dark:border-[#38BDF8] ring-2 ring-[#2563EB]/25'
          : isRejected
            ? 'border border-dashed border-red-500/70 opacity-85'
            : 'border border-[var(--border-hairline)] hover:border-[#2563EB]/60'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-[#2563EB] dark:!bg-[#38BDF8] !w-2 !h-2 !border-0" />
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wide mb-1">
        <span className={`${typeClass} font-semibold truncate`}>{c.type.replace('_', ' ')}</span>
        <span className={`${statusInfo.colorClass} font-semibold shrink-0`}>{statusInfo.text}</span>
      </div>
      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{c.label}</div>
      {c.subtitle ? <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{c.subtitle}</div> : null}
      <Handle type="source" position={Position.Right} className="!bg-[#2563EB] dark:!bg-[#38BDF8] !w-2 !h-2 !border-0" />
    </div>
  );
}

const nodeTypes = { causalNode: CausalCustomNode };

export function CausalGraphCanvas({
  nodes,
  edges,
  onSelectNode,
  selectedNodeId,
}: CausalGraphCanvasProps) {
  const [hideRejected, setHideRejected] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const { flowNodes, flowEdges } = useMemo(() => {
    const visibleNodes = nodes.filter((n) => {
      if (hideRejected && n.status === 'REJECTED') return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          n.label.toLowerCase().includes(q) ||
          (n.subtitle ?? '').toLowerCase().includes(q) ||
          n.type.toLowerCase().includes(q)
        );
      }
      return true;
    });
    const visibleIds = new Set(visibleNodes.map((n) => n.id));
    const visibleEdges = edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to));

    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: 'LR', ranksep: 72, nodesep: 28 });

    for (const n of visibleNodes) {
      g.setNode(n.id, { width: 252, height: 76 });
    }
    for (const e of visibleEdges) {
      g.setEdge(e.from, e.to);
    }
    dagre.layout(g);

    const rfNodes: Node[] = visibleNodes.map((n) => {
      const pos = g.node(n.id);
      return {
        id: n.id,
        type: 'causalNode',
        position: { x: pos.x - 126, y: pos.y - 38 },
        data: { causal: n },
        selected: n.id === selectedNodeId,
      };
    });

    const rfEdges: Edge[] = visibleEdges.map((e, idx) => {
      const isBlock = e.relation === 'BLOCKED_BY';
      return {
        id: `edge_${e.from}_${e.to}_${idx}`,
        source: e.from,
        target: e.to,
        label: e.label || e.relation,
        animated: isBlock,
        style: {
          stroke: isBlock ? '#EF4444' : '#64748B',
          strokeWidth: isBlock ? 2 : 1.5,
        },
        labelStyle: { fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' },
        labelBgStyle: { fill: 'var(--bg-surface)', fillOpacity: 0.92 },
      };
    });

    return { flowNodes: rfNodes, flowEdges: rfEdges };
  }, [nodes, edges, hideRejected, searchTerm, selectedNodeId]);

  return (
    <div className="border border-[var(--border-hairline)] rounded-lg overflow-hidden bg-[var(--bg-canvas)]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-3">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filtrar nós no grafo..."
            className="w-56 px-2.5 py-1.5 text-xs bg-[var(--bg-inset)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[#2563EB]"
          />
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={hideRejected}
              onChange={(e) => setHideRejected(e.target.checked)}
              className="rounded border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[#2563EB]"
            />
            Ocultar regras descartadas
          </label>
        </div>
        <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums whitespace-nowrap">
          {flowNodes.length} nós · {flowEdges.length} relações
        </div>
      </div>

      <div className="h-[460px] w-full">
        <ReactFlow
          nodes={flowNodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          fitView
          onNodeClick={(_evt, node) => {
            const causal = (node.data as { causal?: CausalNode })?.causal;
            if (causal) onSelectNode(causal);
          }}
        >
          <Background color="var(--rf-grid)" gap={20} size={1} />
          <Controls />
          <MiniMap
            nodeColor={(n) => {
              const causal = (n.data as { causal?: CausalNode })?.causal;
              return causal ? NODE_TYPE_COLORS[causal.type] : '#2563EB';
            }}
            maskColor="var(--rf-mask)"
          />
        </ReactFlow>
      </div>
    </div>
  );
}
