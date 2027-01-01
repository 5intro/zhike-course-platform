import { api } from '../../shared/http/client.ts';
import type { Chapter, KnowledgeEdge, KnowledgeGraph, KnowledgeNode } from './model';

export type ChapterFields = Pick<Chapter, 'name' | 'sortOrder'>;
export type NodeFields = Pick<KnowledgeNode, 'chapterId' | 'name' | 'description' | 'status'>;
export type EdgeFields = Pick<KnowledgeEdge, 'sourceId' | 'targetId' | 'kind'>;

export type Versioned = { id: string; version: number };

export const knowledgeKey = (userId: string | undefined, courseId: string) =>
  ['course-knowledge', userId, courseId] as const;

export function readGraph(courseId: string, signal: AbortSignal) {
  return api<KnowledgeGraph>(`/courses/${encodeURIComponent(courseId)}/knowledge-graph`, { signal });
}

function saveVersioned<T>(path: string, courseId: string, fields: object, current?: Versioned) {
  return api<T>(current ? `${path}/${encodeURIComponent(current.id)}` : path, {
    method: current ? 'PATCH' : 'POST',
    body: { ...fields, courseId, ...(current && { version: current.version }) },
  });
}

export function saveChapter(courseId: string, fields: ChapterFields, current?: Versioned) {
  return saveVersioned<Chapter>('/knowledge-chapters', courseId, fields, current);
}

export function saveNode(courseId: string, fields: NodeFields, current?: Versioned) {
  return saveVersioned<KnowledgeNode>('/knowledge-nodes', courseId, fields, current);
}

export function createEdge(courseId: string, fields: EdgeFields) {
  return api<KnowledgeEdge>('/knowledge-edges', { method: 'POST', body: { ...fields, courseId } });
}

export function removeEdge(courseId: string, id: string) {
  const query = new URLSearchParams({ courseId });
  return api<{ deleted: boolean }>(`/knowledge-edges/${encodeURIComponent(id)}?${query}`, { method: 'DELETE' });
}
