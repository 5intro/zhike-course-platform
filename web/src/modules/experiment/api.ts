import { api } from '../../shared/http/client';
import type { PageResult } from '../../shared/http/client';
import type { ExperimentDetail, ExperimentInput, ExperimentSummary, FrozenSubmissionVersion, Grade, KnowledgePoint, Submission, SubmissionKind } from './model';

export const labKeys = {
  all: (userId: string) => ['lab', userId] as const,
  list: (userId: string, courseId: string | undefined, page: number) => ['lab', userId, 'list', courseId, page] as const,
  detail: (userId: string, id: string) => ['lab', userId, 'detail', id] as const,
  history: (userId: string, id: string, teacher: boolean, page: number, studentId?: string) =>
    ['lab', userId, 'history', id, teacher, page, studentId] as const,
  histories: (userId: string, id: string) => ['lab', userId, 'history', id] as const,
  latestFormal: (userId: string, id: string) => ['lab', userId, 'history', id, 'latest-formal'] as const,
  submission: (userId: string, experimentId: string, id: string | null) => ['lab', userId, 'submission', experimentId, id] as const,
  frozenVersion: (userId: string, experimentId: string, submissionId: string) =>
    ['lab', userId, 'frozen-version', experimentId, submissionId] as const,
  grades: (userId: string, id: string, page: number) => ['lab', userId, 'grades', id, page] as const,
  gradePages: (userId: string, id: string) => ['lab', userId, 'grades', id] as const,
};

const keyed = (key: string) => ({ 'Idempotency-Key': key });

export const labApi = {
  list: (courseId: string, page: number, signal: AbortSignal) =>
    api<PageResult<ExperimentSummary>>(`/experiments?${new URLSearchParams({ courseId, page: String(page), pageSize: '20' })}`, { signal }),
  detail: (id: string, signal: AbortSignal) => api<ExperimentDetail>(`/experiments/${id}`, { signal }),
  create: (body: ExperimentInput, key: string) =>
    api<ExperimentDetail>('/experiments', { method: 'POST', body, headers: keyed(key) }),
  edit: (id: string, body: ExperimentInput) =>
    api<ExperimentDetail>(`/experiments/${id}`, { method: 'PUT', body }),
  publish: (id: string, version: number, key: string) =>
    api<ExperimentDetail>(`/experiments/${id}/publish`, { method: 'POST', body: { version }, headers: keyed(key) }),
  knowledgePoints: (courseId: string, signal: AbortSignal) =>
    api<KnowledgePoint[]>(`/experiments/knowledge-points?courseId=${encodeURIComponent(courseId)}`, { signal }),
  submit: (id: string, kind: SubmissionKind, experimentVersionId: string, sourceCode: string, key: string) =>
    api<Submission>(`/experiments/${id}/${kind === 'SAMPLE' ? 'runs' : 'submissions'}`, {
      method: 'POST', headers: keyed(key), body: { experimentVersionId, language: 'c', sourceCode },
    }),
  submission: (id: string, signal: AbortSignal) => api<Submission>(`/lab-submissions/${id}`, { signal }),
  frozenVersion: (id: string, signal: AbortSignal) =>
    api<FrozenSubmissionVersion>(`/lab-submissions/${id}/version`, { signal }),
  history: (id: string, teacher: boolean, page: number, signal: AbortSignal, studentId?: string) =>
    api<PageResult<Submission>>(
      `/experiments/${id}/${teacher ? 'submissions' : 'my-submissions'}?${new URLSearchParams({
        page: String(page), pageSize: '20', ...(teacher && studentId ? { studentId } : {}),
      })}`, { signal },
    ),
  latestFormal: (id: string, signal: AbortSignal) =>
    api<PageResult<Submission>>(`/experiments/${id}/my-submissions?kind=FORMAL&page=1&pageSize=1`, { signal }),
  grades: (id: string, page: number, signal: AbortSignal) =>
    api<PageResult<Grade>>(`/experiments/${id}/grades?page=${page}&pageSize=20`, { signal }),
  rejudge: (id: string, experimentVersionId: string, reason: string, key: string) =>
    api<Submission>(`/lab-submissions/${id}/rejudge`, {
      method: 'POST', body: { experimentVersionId, reason }, headers: keyed(key),
    }),
};
