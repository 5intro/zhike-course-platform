import { ApiError } from '../../shared/http/client.ts';
import type { KnowledgeGraph } from './model';

export type GraphAccess =
  | { mode: 'content'; data: KnowledgeGraph }
  | { mode: 'failure'; error: Error };

export async function checkGraphAccess(courseId: string, request: Promise<KnowledgeGraph>): Promise<GraphAccess> {
  try {
    const data = await request;
    if (data?.courseId !== courseId) {
      return { mode: 'failure', error: new Error('课程图谱响应与当前课程不符') };
    }
    return { mode: 'content', data };
  } catch (error) {
    // The graph endpoint authorizes the whole course. Store a denial in place of the old graph.
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) return { mode: 'failure', error };
    throw error;
  }
}

export function graphView(access: GraphAccess | undefined, error: Error | null, updatedSinceEntry: boolean) {
  if (updatedSinceEntry && access?.mode === 'content') return access;
  if (error) return { mode: 'failure', error } as const;
  if (updatedSinceEntry && access) return access;
  return { mode: 'loading' } as const;
}

export function writeAccessAction(error: unknown) {
  if (!(error instanceof ApiError)) return;
  if (error.status === 401 || (error.status === 403 && error.code === 'PASSWORD_CHANGE_REQUIRED')) return 'deny';
  // A write's 403 can be CSRF, and its 404 can be an absent object in an accessible course.
  if (error.status === 403 || error.status === 404) return 'recheck';
}

export function editVersion(confirmed: number | undefined, latest: number | undefined, error: unknown) {
  const hasConflict = error instanceof ApiError && error.status === 409;
  const canConfirm = confirmed !== undefined && latest !== undefined && latest > confirmed;
  return {
    blocked: confirmed !== undefined && (hasConflict || confirmed !== latest),
    confirm: canConfirm ? latest : undefined,
  };
}
