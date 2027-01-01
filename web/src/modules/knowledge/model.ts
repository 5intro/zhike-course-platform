export interface Chapter {
  id: string;
  name: string;
  sortOrder: number;
  version: number;
}

export type NodeStatus = 'ACTIVE' | 'INACTIVE';
export type EdgeKind = 'PREREQUISITE' | 'RELATED';

export interface KnowledgeNode {
  id: string;
  chapterId: string;
  name: string;
  description: string;
  status: NodeStatus;
  version: number;
}

export interface KnowledgeEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: EdgeKind;
}

export interface KnowledgeGraph {
  courseId: string;
  courseStatus: 'DRAFT' | 'OPEN' | 'ARCHIVED';
  chapters: Chapter[];
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
}

export const edgeLabel: Record<EdgeKind, string> = { PREREQUISITE: '先修', RELATED: '相关' };

export function filterGraph(graph: KnowledgeGraph, chapterId: string | undefined, query: string) {
  const term = query.trim().toLocaleLowerCase();
  const nodes = graph.nodes.filter(node => {
    const matchesChapter = !chapterId || node.chapterId === chapterId;
    const matchesText = [node.name, node.description].some(text => text.toLocaleLowerCase().includes(term));
    return matchesChapter && matchesText;
  });
  const visibleIds = new Set(nodes.map(node => node.id));
  const edges = graph.edges.filter(edge => visibleIds.has(edge.sourceId) && visibleIds.has(edge.targetId));
  return { nodes, edges };
}
