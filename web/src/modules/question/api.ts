import { api, type PageResult } from '../../shared/http/client.ts';
import { createBody, type Catalog, type Detail, type Draft, type Filters, type Summary, type TypeName } from './model.ts';

export const pageSize = 20;

export function getCatalog(courseId: string, signal: AbortSignal) {
  return api<Catalog>(`/courses/${courseId}/question-types`, { signal });
}

export function getQuestions(courseId: string, filters: Filters, signal: AbortSignal) {
  const params = new URLSearchParams({ courseId, page: String(filters.page), pageSize: String(pageSize) });
  if (filters.q) params.set('q', filters.q);
  if (filters.typeCode) params.set('typeCode', filters.typeCode);
  if (filters.difficulty) params.set('difficulty', filters.difficulty);
  return api<PageResult<Summary>>(`/questions?${params}`, { signal });
}

export function getPreview(courseId: string, id: string, signal: AbortSignal) {
  return api<Detail>(`/questions/${id}?courseId=${courseId}`, { signal });
}

export function createQuestion(courseId: string, draft: Draft) {
  return api<Summary>('/questions', { method: 'POST', body: createBody(courseId, draft) });
}

export function renameType(courseId: string, type: TypeName) {
  return api<TypeName>(`/courses/${courseId}/question-types/${type.typeCode}`, {
    method: 'PATCH', body: { displayName: type.displayName },
  });
}
