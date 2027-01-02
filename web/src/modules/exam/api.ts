import { api, type PageResult } from '../../shared/http/client';
import type { Attempt, BankQuestion, ExamDetail, ExamDraft, Grading, GradingSummary,
  PaperQuestion, PublishExam, Result, SavedAnswer, Answer, Statistics, Summary } from './model';

function params(values: Record<string, string | number | undefined>) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (value !== undefined && value !== '') query.set(name, String(value));
  return '?' + query.toString();
}
const write = (method: string, body?: unknown, key?: string) => ({
  method, body, headers: key ? { 'Idempotency-Key': key } : undefined,
});
export const examApi = {
  list: (filters: { courseId?: string; status?: string; page: number }, signal: AbortSignal) =>
    api<PageResult<Summary>>('/exams' + params(filters), { signal }),
  detail: (id: string, signal?: AbortSignal) => api<ExamDetail>('/exams/' + id, { signal }),
  save: (draft: ExamDraft, id?: string, key?: string) =>
    api<ExamDetail>(id ? '/exams/' + id : '/exams', write(id ? 'PATCH' : 'POST', draft, key)),
  bank: (courseId: string, q: string, page: number, signal: AbortSignal) =>
    api<PageResult<BankQuestion>>('/exams/question-bank' + params({ courseId, q, page }), { signal }),
  preview: (id: string, signal: AbortSignal) => api<PaperQuestion[]>('/exams/' + id + '/preview', { signal }),
  publish: (id: string, input: PublishExam, key: string) =>
    api<ExamDetail>('/exams/' + id + '/publish', write('POST', input, key)),
  start: (id: string) => api<Attempt>('/exams/' + id + '/attempts', write('POST')),
  attempt: (id: string, signal?: AbortSignal) => api<Attempt>('/exam-attempts/' + id, { signal }),
  saveAnswer: (id: string, questionId: string, answer: Answer | null, version: number) =>
    api<SavedAnswer>('/exam-attempts/' + id + '/answers/' + questionId, write('PUT', { answer, version })),
  submit: (id: string) => api<Attempt>('/exam-attempts/' + id + '/submit', write('POST')),
  attempts: (id: string, page: number, signal: AbortSignal) =>
    api<PageResult<GradingSummary>>('/exams/' + id + '/attempts' + params({ page }), { signal }),
  grading: (id: string, attemptId: string, signal?: AbortSignal) =>
    api<Grading>('/exams/' + id + '/attempts/' + attemptId, { signal }),
  grade: (id: string, attemptId: string, questionId: string, score: number, reason: string) =>
    api<Grading>('/exams/' + id + '/attempts/' + attemptId + '/grades/' + questionId, write('PUT', { score, reason })),
  publishResults: (id: string, key: string) =>
    api<ExamDetail>('/exams/' + id + '/results/publish', write('POST', undefined, key)),
  result: (id: string, signal?: AbortSignal) => api<Result>('/exams/' + id + '/results/me', { signal }),
  statistics: (id: string, signal?: AbortSignal) => api<Statistics>('/exams/' + id + '/statistics', { signal }),
};
