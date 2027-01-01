import { useId } from 'react';
import { Button } from 'antd';
import { layoutGraph } from '../graphLayout';
import { edgeLabel, type KnowledgeEdge, type KnowledgeNode } from '../model';

export function GraphDiagram({ nodes, edges, open }: {
  nodes: KnowledgeNode[]; edges: KnowledgeEdge[]; open: (node: KnowledgeNode) => void;
}) {
  const arrow = useId();
  const diagram = layoutGraph(nodes, edges);
  const { width, height } = diagram;
  return <div className="knowledge-diagram-scroll" tabIndex={0} role="region" aria-label="知识关系图">
    <div className="knowledge-diagram" style={{ width, height }}>
      <svg aria-hidden="true" width={width} height={height}>
        <defs><marker id={arrow} markerWidth="9" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0 L9 4 L0 8 Z" fill="#326454"/>
        </marker></defs>
        {diagram.edges.map(({ edge, points }) => {
          const prerequisite = edge.kind === 'PREREQUISITE';
          return <polyline key={edge.id} points={points.map(({ x, y }) => `${x},${y}`).join(' ')}
            fill="none" stroke={prerequisite ? '#326454' : '#7b8080'} strokeWidth={2}
            strokeDasharray={prerequisite ? undefined : '5 4'} markerEnd={prerequisite ? `url(#${arrow})` : undefined}/>;
        })}
        {diagram.edges.map(({ edge, label }) => <g key={edge.id} pointerEvents="none">
          <rect {...label} rx={4} fill="#fff"/>
          <text x={label.x + label.width / 2} y={label.y + label.height / 2} textLength={24} lengthAdjust="spacingAndGlyphs"
            className="knowledge-diagram-label" textAnchor="middle" dominantBaseline="central">{edgeLabel[edge.kind]}</text>
        </g>)}
      </svg>
      {diagram.nodes.map(({ node, x, y, width, height }) =>
        <Button key={node.id} title={node.name} onClick={() => open(node)}
          style={{ left: x, top: y, width, height }} className="knowledge-diagram-node">{node.name}</Button>)}
    </div>
  </div>;
}
