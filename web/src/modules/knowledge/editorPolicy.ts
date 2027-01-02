import { ApiError } from '../../shared/http/client.ts';
import type { Chapter, KnowledgeGraph, KnowledgeNode } from './model';
import type { ChapterFields, EdgeFields, NodeFields } from './requests';

export type Editor =
  | { type: 'chapter'; current?: Chapter }
  | { type: 'node'; current?: KnowledgeNode; chapterId?: string }
  | { type: 'edge' };

type EditorFields = Partial<ChapterFields & NodeFields & EdgeFields>;

export interface DraftChanges {
  fields?: EditorFields;
  confirmed?: number;
  error?: Error;
}

export interface EditorDraft extends DraftChanges {
  scope: string;
  editor: Editor;
  edgeReset?: number;
}

export function workspaceKey(userId: string, role: string, courseId: string) {
  return JSON.stringify([userId, role, courseId]);
}

export function openDraft(scope: string, editor: Editor): EditorDraft {
  return { scope, editor, confirmed: editor.type === 'edge' ? undefined : editor.current?.version };
}

export type GraphAccess =
  | { mode: 'content'; data: KnowledgeGraph }
  | { mode: 'failure'; error: Error };

export interface GraphCheck {
  attempt: number;
  denial?: Error;
}

type FetchStatus = 'fetching' | 'paused' | 'idle';

interface GraphQuery {
  status: 'pending' | 'error' | 'success';
  fetchStatus: FetchStatus;
  data?: GraphAccess;
}

export function canWriteGraph(check: GraphCheck, current: GraphCheck, graph?: GraphQuery) {
  return check === current && !check.denial && graph?.status === 'success' && graph.fetchStatus === 'idle' &&
    graph.data?.mode === 'content' && graph.data.data.courseStatus !== 'ARCHIVED';
}

function accessDenied(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

export async function checkGraphAccess(courseId: string, request: Promise<KnowledgeGraph>): Promise<GraphAccess> {
  try {
    const data = await request;
    if (data?.courseId !== courseId) {
      return { mode: 'failure', error: new Error('课程图谱响应与当前课程不符') };
    }
    return { mode: 'content', data };
  } catch (error) {
    // A denial from the graph GET applies to the entire course.
    if (error instanceof Error && accessDenied(error)) return { mode: 'failure', error };
    throw error;
  }
}

export function graphView(check: GraphCheck, access: GraphAccess | undefined, error: Error | null, fetchStatus: FetchStatus) {
  if (check.denial) return { mode: 'failure', error: check.denial } as const;
  if (access?.mode === 'content') return access;
  if (access?.mode === 'failure' && accessDenied(access.error)) return access;
  if (check.attempt > 0) return { mode: 'recheck', fetchStatus } as const;
  if (error) return { mode: 'failure', error } as const;
  if (access) return access;
  return { mode: 'loading' } as const;
}

export function restartGraphCheck(current: GraphCheck): GraphCheck {
  return current.denial ? current : { attempt: current.attempt + 1 };
}

export function nextGraphCheck(current: GraphCheck, error: Error): GraphCheck {
  if (current.denial || !(error instanceof ApiError)) return current;
  if (error.status === 401 || (error.status === 403 &&
    ['PASSWORD_CHANGE_REQUIRED', 'SESSION_CHANGED'].includes(error.code))) {
    return { attempt: current.attempt + 1, denial: error };
  }
  // Write 403 can be CSRF. Write 404 can be a missing object in an accessible course.
  if (error.status === 403 || error.status === 404) return restartGraphCheck(current);
  return current;
}

export function retainDraft(scope: string, draft: EditorDraft | undefined, access: GraphAccess): EditorDraft | undefined {
  if (draft?.scope !== scope) return;
  if (access.mode === 'failure') return accessDenied(access.error) ? undefined : draft;
  if (access.data.courseStatus === 'ARCHIVED') return;
  const { editor } = draft;
  if (editor.type === 'edge') return retainEdgeEndpoints(draft, access.data.nodes);
  if (!editor.current) return draft;
  const id = editor.current.id;
  const records = editor.type === 'chapter' ? access.data.chapters : access.data.nodes;
  return records.some(record => record.id === id) ? draft : undefined;
}

function retainEdgeEndpoints(draft: EditorDraft, nodes: KnowledgeNode[]): EditorDraft {
  const { sourceId, targetId } = draft.fields ?? {};
  if (!sourceId && !targetId) return draft;
  const active = new Set(nodes.filter(node => node.status === 'ACTIVE').map(node => node.id));
  const source = sourceId && !active.has(sourceId) ? undefined : sourceId;
  const target = targetId && !active.has(targetId) ? undefined : targetId;
  if (source === sourceId && target === targetId) return draft;
  return {
    ...draft,
    fields: { ...draft.fields, sourceId: source, targetId: target },
    edgeReset: (draft.edgeReset ?? 0) + 1,
    error: new Error('所选起点或终点已不可用，请重新选择'),
  };
}

export function editVersion(confirmed: number | undefined, latest: number | undefined, error: unknown) {
  const hasConflict = error instanceof ApiError && error.status === 409;
  const canConfirm = confirmed !== undefined && latest !== undefined && latest > confirmed;
  return {
    blocked: confirmed !== undefined && (hasConflict || confirmed !== latest),
    confirm: canConfirm ? latest : undefined,
  };
}
