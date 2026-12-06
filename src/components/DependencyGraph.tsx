import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import { Download } from 'lucide-react';
import { architectureView, svgArchitecture, type ViewOptions } from '../architecture';
import { GRAPH_LIMIT } from '../graph';
import { SourceNode } from './SourceNode';
import type { RepositoryGraph } from '../types';
const nodeTypes = { source: SourceNode };
interface Props {
  graph: RepositoryGraph;
  query: string;
  focus: string | null;
  selected: string | null;
  onSelect: (id: string) => void;
  theme?: 'dark' | 'light';
  options: ViewOptions;
  onDrill: (group: string) => void;
  onExport?: (svg: string) => Promise<void>;
}
export function DependencyGraph({
  graph,
  query,
  focus,
  selected,
  onSelect,
  theme = 'dark',
  options,
  onDrill,
  onExport,
}: Props) {
  const impactSelection = options.impact ? selected : null;
  const layout = useMemo(
    () => architectureView(graph, query, focus, impactSelection, options),
    [graph, query, focus, impactSelection, options],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(layout.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(layout.edges);
  const [exporting, setExporting] = useState(false);
  useEffect(() => {
    setNodes(layout.nodes);
    setEdges(layout.edges);
  }, [layout, setNodes, setEdges]);
  useEffect(() => {
    setNodes((current) => current.map((n) => ({ ...n, selected: n.data.fileId === selected })));
  }, [selected, layout, setNodes]);
  return (
    <div className="graph-canvas" data-testid="dependency-graph">
      <ReactFlow
        key={`${graph.root}:${query}:${focus}:${options.mode}:${options.cyclesOnly}:${options.impact}`}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_, node) =>
          node.data.cluster !== undefined
            ? onDrill(String(node.data.cluster))
            : onSelect(String(node.data.fileId))
        }
        nodesConnectable={false}
        edgesReconnectable={false}
        nodesFocusable
        edgesFocusable={false}
        deleteKeyCode={null}
        fitView
        minZoom={0.12}
        maxZoom={2}
        colorMode={theme}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1}
          color={theme === 'dark' ? '#283244' : '#aebfdb'}
        />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor="#688ac8"
          maskColor={theme === 'dark' ? '#080c14bb' : '#eaf1facc'}
          style={{ width: 115, height: 80 }}
        />
      </ReactFlow>
      <button
        className="graph-export secondary small"
        disabled={!onExport || exporting}
        onClick={async () => {
          setExporting(true);
          try {
            await onExport?.(
              svgArchitecture(nodes, edges, `${graph.name} — ${options.mode}`, layout.matched),
            );
          } finally {
            setExporting(false);
          }
        }}
      >
        <Download size={13} />
        {exporting ? 'Exporting…' : 'Export SVG'}
      </button>
      <div className="graph-hint">
        {options.mode === 'clusters'
          ? 'Click a directory to explore its files'
          : options.mode === 'symbols'
            ? 'Dashed edges are syntactic candidates · Click to read source'
            : 'Drag to explore · Scroll to zoom · Arrows follow imports'}
      </div>
      {layout.matched > GRAPH_LIMIT && (
        <div className="graph-notice" role="status">
          Showing {GRAPH_LIMIT} of {layout.matched} matching nodes. Search or focus to narrow the
          map.
        </div>
      )}
      {nodes.length === 0 && <div className="graph-empty">No files match this view.</div>}
    </div>
  );
}
