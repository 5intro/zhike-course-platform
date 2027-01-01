import type { User } from '../../shared/auth/AuthProvider';
import { ApiError, api } from '../../shared/http/client.ts';
import { checkGraphAccess } from './editorPolicy.ts';
import type { Chapter, KnowledgeEdge, KnowledgeGraph, KnowledgeNode } from './model';

export type ChapterFields = Pick<Chapter, 'name' | 'sortOrder'>;
export type NodeFields = Pick<KnowledgeNode, 'chapterId' | 'name' | 'description' | 'status'>;
export type EdgeFields = Pick<KnowledgeEdge, 'sourceId' | 'targetId' | 'kind'>;

export type SessionIdentity = Pick<User, 'id' | 'role'>;

export type Versioned = { id: string; version: number };

export const knowledgeKey = (userId: string, courseId: string, visit: string, attempt: number) =>
  ['course-knowledge', userId, courseId, visit, attempt] as const;

export function readGraph(courseId: string, signal: AbortSignal) {
  return api<KnowledgeGraph>(`/courses/${encodeURIComponent(courseId)}/knowledge-graph`, { signal });
}

async function confirmSession(expected: SessionIdentity, signal: AbortSignal) {
  const user = await api<SessionIdentity & Pick<User, 'mustChangePassword'>>('/me', { signal });
  if (!user?.id || !user.role || typeof user.mustChangePassword !== 'boolean') {
    throw new Error('暂时无法确认当前登录身份，请重试');
  }
  if (user.id !== expected.id || user.role !== expected.role) {
    throw new ApiError(403, 'SESSION_CHANGED', '登录账号或角色已变化，请刷新页面确认当前登录状态');
  }
  if (user.mustChangePassword) {
    throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', '请先修改初始密码');
  }
}

export function readVerifiedGraph(courseId: string, user: SessionIdentity, signal: AbortSignal) {
  return checkGraphAccess(courseId, (async () => {
    // Use fresh same-origin reads around the graph request. The page's cached user can belong to an earlier session.
    await confirmSession(user, signal);
    const graph = await readGraph(courseId, signal);
    await confirmSession(user, signal);
    return graph;
  })());
}

function saveVersioned<T>(path: string, courseId: string, fields: object, current?: Versioned, signal?: AbortSignal) {
  return api<T>(current ? `${path}/${encodeURIComponent(current.id)}` : path, {
    signal,
    method: current ? 'PATCH' : 'POST',
    body: { ...fields, courseId, ...(current && { version: current.version }) },
  });
}

export function saveChapter(courseId: string, fields: ChapterFields, current?: Versioned, signal?: AbortSignal) {
  return saveVersioned<Chapter>('/knowledge-chapters', courseId, fields, current, signal);
}

export function saveNode(courseId: string, fields: NodeFields, current?: Versioned, signal?: AbortSignal) {
  return saveVersioned<KnowledgeNode>('/knowledge-nodes', courseId, fields, current, signal);
}

export function createEdge(courseId: string, fields: EdgeFields, signal?: AbortSignal) {
  return api<KnowledgeEdge>('/knowledge-edges', { method: 'POST', body: { ...fields, courseId }, signal });
}

export function removeEdge(courseId: string, id: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ courseId });
  return api<{ deleted: boolean }>(`/knowledge-edges/${encodeURIComponent(id)}?${query}`, { method: 'DELETE', signal });
}
