import { ApiError, api, type PageResult } from '../../shared/http/client.ts';
import {
  createBody, type Catalog, type Detail, type Draft, type Filters, type HistoricalVersion,
  type PublishedQuestionStatus, type RevisionSummary, type Summary, type TypeName,
} from './model.ts';

export const pageSize = 20;

export function getCatalog(courseId: string, signal: AbortSignal) {
  return api<Catalog>(`/courses/${courseId}/question-types`, { signal });
}

export function getQuestions(courseId: string, filters: Filters, signal: AbortSignal) {
  const params = new URLSearchParams({ courseId, page: String(filters.page), pageSize: String(pageSize) });
  if (filters.q) params.set('q', filters.q);
  if (filters.typeCode) params.set('typeCode', filters.typeCode);
  if (filters.difficulty) params.set('difficulty', filters.difficulty);
  if (filters.status) params.set('status', filters.status);
  return api<PageResult<Summary>>(`/questions?${params}`, { signal });
}

export function getPreview(courseId: string, id: string, signal: AbortSignal) {
  return api<Detail>(`/questions/${id}?courseId=${courseId}`, { signal });
}

export interface HistoryScope { userId: string; courseId: string; id: string }

export function historyPageQuery({ userId, courseId, id }: HistoryScope, page: number, beforeVersion?: number) {
  const params = new URLSearchParams({ courseId, page: String(page), pageSize: String(pageSize) });
  if (beforeVersion !== undefined) params.set('beforeVersion', String(beforeVersion));
  return {
    queryKey: ['question-history', userId, courseId, id, page, beforeVersion ?? null] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api<PageResult<RevisionSummary> & { beforeVersion: number }>(`/questions/${id}/versions?${params}`, { signal }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  };
}

export function historyVersionQuery({ userId, courseId, id }: HistoryScope, version: number) {
  return {
    queryKey: ['question-history-preview', userId, courseId, id, version] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api<HistoricalVersion>(`/questions/${id}/versions/${version}?courseId=${courseId}`, { signal }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  };
}

export function createQuestion(courseId: string, draft: Draft) {
  return api<Summary>('/questions', { method: 'POST', body: createBody(courseId, draft) });
}

export function reviseQuestion(courseId: string, current: Summary, draft: Draft) {
  return api<Summary>(`/questions/${current.id}`, {
    method: 'PATCH',
    body: { ...createBody(courseId, draft), expectedVersion: current.version, expectedStatus: current.status },
  });
}

export function changeQuestionStatus(courseId: string, current: Summary, status: PublishedQuestionStatus) {
  return api<Summary>(`/questions/${current.id}/status`, {
    method: 'PATCH',
    body: { courseId, expectedVersion: current.version, expectedStatus: current.status, status },
  });
}

export function isQuestionStateConflict(error: unknown) {
  return error instanceof ApiError && error.status === 409 && error.code === 'QUESTION_STATE_CHANGED';
}

export function renameType(courseId: string, type: TypeName) {
  return api<TypeName>(`/courses/${courseId}/question-types/${type.typeCode}`, {
    method: 'PATCH', body: { displayName: type.displayName },
  });
}
