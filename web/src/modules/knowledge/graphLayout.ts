import type { KnowledgeEdge, KnowledgeNode } from './model';

const columns = 4;
const boxHeight = 36;
const labelWidth = 36;
const labelHeight = 20;
const portSpacing = labelWidth + 12;
const rowSpacing = labelHeight + 2;
const gutterSpacing = 10;

interface Cell { row: number; column: number; ports: number }
interface Point { x: number; y: number }

function offsets(sizes: number[]) {
  let offset = 0;
  return sizes.map(size => {
    const start = offset;
    offset += size;
    return start;
  });
}

export function layoutGraph(nodes: KnowledgeNode[], edges: KnowledgeEdge[]) {
  const cells = nodes.map((_, index): Cell => ({ row: Math.floor(index / columns), column: index % columns, ports: 0 }));
  const cellById = new Map(nodes.map((node, index) => [node.id, cells[index]]));
  const rowTracks = Array<number>(Math.ceil(nodes.length / columns)).fill(0);
  const columnTracks = Array<number>(Math.min(nodes.length, columns)).fill(0);
  const routes = edges.flatMap(edge => {
    const source = cellById.get(edge.sourceId);
    const target = cellById.get(edge.targetId);
    if (!source || !target || source === target) return [];
    const sourceTrack = rowTracks[source.row]++;
    const sameRow = source.row === target.row;
    return [{
      edge, source, target, sourceTrack,
      sourcePort: source.ports++, targetPort: target.ports++,
      targetTrack: sameRow ? sourceTrack : rowTracks[target.row]++,
      gutterTrack: sameRow ? undefined : columnTracks[target.column]++,
    }];
  });

  const boxWidths = columnTracks.map(() => 148);
  for (const cell of cells) {
    boxWidths[cell.column] = Math.max(boxWidths[cell.column], (cell.ports + 1) * portSpacing);
  }
  const columnWidths = columnTracks.map((count, column) => boxWidths[column] + 68 + count * gutterSpacing);
  const rowHeights = rowTracks.map(count => boxHeight + 32 + count * rowSpacing);
  const left = offsets(columnWidths);
  const top = offsets(rowHeights);
  const box = ({ row, column }: Cell) => ({
    x: left[column] + 12, y: top[row] + 12, width: boxWidths[column], height: boxHeight,
  });
  const port = (cell: Cell, index: number): Point => {
    const { x, y, width } = box(cell);
    return { x: x + width / 2 + (index - (cell.ports - 1) / 2) * portSpacing, y: y + boxHeight + 4 };
  };

  return {
    width: columnWidths.reduce((total, width) => total + width, 0),
    height: rowHeights.reduce((total, height) => total + height, 0),
    nodes: nodes.map((node, index) => ({ node, ...box(cells[index]) })),
    edges: routes.map(({ edge, source, target, sourcePort, targetPort, sourceTrack, targetTrack, gutterTrack }) => {
      const start = port(source, sourcePort);
      const end = port(target, targetPort);
      const fromY = start.y + 16 + sourceTrack * rowSpacing;
      const toY = end.y + 16 + targetTrack * rowSpacing;
      const bendX = gutterTrack === undefined ? end.x : box(target).x + boxWidths[target.column] + 36 + gutterTrack * gutterSpacing;
      // Same-row edges pass below the nodes. Cross-row edges change rows in a dedicated column gutter.
      const points = [start, { x: start.x, y: fromY }, { x: bendX, y: fromY }];
      if (gutterTrack !== undefined) points.push({ x: bendX, y: toY }, { x: end.x, y: toY });
      points.push(end);
      // The first half-port interval stays inside the source column and clear of other stems and gutters.
      const labelX = start.x + Math.sign(bendX - start.x) * portSpacing / 2;
      const label = { x: labelX - labelWidth / 2, y: fromY - labelHeight / 2, width: labelWidth, height: labelHeight };
      return { edge, points, label };
    }),
  };
}
