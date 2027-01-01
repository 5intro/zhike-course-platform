import { ApiError } from '../../shared/http/client.ts';
import type { KnowledgeGraph } from './model';

export function accessDenied(error: unknown): error is ApiError {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

export function graphView(courseId: string, data: KnowledgeGraph | undefined, error: Error | null, verified: boolean) {
  if (accessDenied(error)) return { mode: 'failure', error } as const;
  if (data && data.courseId !== courseId) {
    return { mode: 'failure', error: new Error('课程图谱响应与当前课程不符') } as const;
  }
  if (verified && data) return { mode: 'content', data } as const;
  if (verified && error) return { mode: 'failure', error } as const;
  return { mode: 'loading' } as const;
}

export function editVersion(confirmed: number | undefined, latest: number | undefined, error: unknown) {
  const hasConflict = error instanceof ApiError && error.status === 409;
  const canConfirm = confirmed !== undefined && latest !== undefined && latest > confirmed;
  return {
    blocked: confirmed !== undefined && (hasConflict || confirmed !== latest),
    confirm: canConfirm ? latest : undefined,
  };
}
