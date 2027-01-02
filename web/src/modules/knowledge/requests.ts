import type { User } from '../../shared/auth/AuthProvider';
import { ApiError, api, clearCsrf } from '../../shared/http/client.ts';
import { checkGraphAccess } from './editorPolicy.ts';
import type { Chapter, KnowledgeEdge, KnowledgeGraph, KnowledgeNode } from './model';

export type ChapterFields = Pick<Chapter, 'name' | 'sortOrder'>;
export type NodeFields = Pick<KnowledgeNode, 'chapterId' | 'name' | 'description' | 'status'>;
export type EdgeFields = Pick<KnowledgeEdge, 'sourceId' | 'targetId' | 'kind'>;

export type SessionIdentity = Pick<User, 'id' | 'role'>;

export type Versioned = { id: string; version: number };

export interface KnowledgeWrite {
  user: SessionIdentity;
  signal: AbortSignal;
  assertWritable: () => void;
}

export const knowledgeKey = (userId: string, courseId: string, visit: string, attempt: number) =>
  ['course-knowledge', userId, courseId, visit, attempt] as const;

export function readGraph(courseId: string, signal: AbortSignal) {
  return api<KnowledgeGraph & { viewer: SessionIdentity }>(`/courses/${encodeURIComponent(courseId)}/knowledge-graph`, { signal });
}

async function confirmSession(expected: SessionIdentity, signal: AbortSignal) {
  const user = await api<SessionIdentity & Pick<User, 'mustChangePassword'>>('/me', { signal });
  if (!user?.id || !user.role || typeof user.mustChangePassword !== 'boolean') {
    throw new Error('暂时无法确认当前登录身份，请重试');
  }
  if (user.id !== expected.id || user.role !== expected.role) {
    throw new ApiError(403, 'SESSION_CHANGED', '登录账号或角色已变化，请重新确认当前登录状态');
  }
  if (user.mustChangePassword) {
    throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', '请先修改初始密码');
  }
}

export function readVerifiedGraph(courseId: string, user: SessionIdentity, signal: AbortSignal) {
  return checkGraphAccess(courseId, (async () => {
    // Confirm the request's own viewer as well as the session before and after it.
    await confirmSession(user, signal);
    const response = await readGraph(courseId, signal);
    if (!response?.viewer || response.viewer.id !== user.id || response.viewer.role !== user.role) {
      throw new ApiError(403, 'SESSION_CHANGED', '无法确认图谱数据属于当前登录身份，请重新确认登录状态');
    }
    await confirmSession(user, signal);
    const { viewer, ...graph } = response;
    return graph;
  })());
}

async function writeForSession<T>(
  path: string, method: 'POST' | 'PATCH' | 'DELETE', body: object | undefined, write: KnowledgeWrite,
): Promise<T> {
  const { user, signal, assertWritable } = write;
  await confirmSession(user, signal);
  const csrf = await api<{ token: string; headerName: string }>('/auth/csrf', { signal });
  if (!csrf?.token || typeof csrf.token !== 'string' || csrf.headerName !== 'X-CSRF-TOKEN') {
    throw new Error('安全会话响应不完整，请重试');
  }
  await confirmSession(user, signal);
  signal.throwIfAborted();
  assertWritable();

  // Pin this session's token through dispatch. The shared writer can acquire a new session's token.
  const headers = new Headers({ [csrf.headerName]: csrf.token });
  if (body) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api/v1${path}`, {
    method, body: body && JSON.stringify(body), headers, signal, credentials: 'same-origin', cache: 'no-store',
  });
  const decoded = await response.json().catch(() => null);
  const payload = decoded && typeof decoded === 'object' ? decoded : { message: '服务响应格式异常' };
  signal.throwIfAborted();
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) clearCsrf();
    if (response.status === 401) window.dispatchEvent(new Event('auth:expired'));
    throw new ApiError(response.status, payload.code ?? 'REQUEST_FAILED', payload.message ?? '请求失败',
      payload.requestId, payload.fieldErrors);
  }
  if (!Object.hasOwn(payload, 'data')) throw new ApiError(502, 'INVALID_RESPONSE', '服务响应不完整，请稍后重试');
  return payload.data as T;
}

function saveVersioned<T>(path: string, courseId: string, fields: object, current: Versioned | undefined, write: KnowledgeWrite) {
  return writeForSession<T>(current ? `${path}/${encodeURIComponent(current.id)}` : path, current ? 'PATCH' : 'POST',
    { ...fields, courseId, ...(current && { version: current.version }) }, write);
}

export function saveChapter(courseId: string, fields: ChapterFields, current: Versioned | undefined, write: KnowledgeWrite) {
  return saveVersioned<Chapter>('/knowledge-chapters', courseId, fields, current, write);
}

export function saveNode(courseId: string, fields: NodeFields, current: Versioned | undefined, write: KnowledgeWrite) {
  return saveVersioned<KnowledgeNode>('/knowledge-nodes', courseId, fields, current, write);
}

export function createEdge(courseId: string, fields: EdgeFields, write: KnowledgeWrite) {
  return writeForSession<KnowledgeEdge>('/knowledge-edges', 'POST', { ...fields, courseId }, write);
}

export function removeEdge(courseId: string, id: string, write: KnowledgeWrite) {
  const query = new URLSearchParams({ courseId });
  return writeForSession<{ deleted: boolean }>(`/knowledge-edges/${encodeURIComponent(id)}?${query}`, 'DELETE', undefined, write);
}
