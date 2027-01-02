import { api } from '../../shared/http/client.ts';

export interface Analysis {
  versionNo: number;
  status: 'UNAVAILABLE' | 'NOT_REQUESTED' | 'READY' | 'READ_ONLY';
  answer: string | null;
}

export function requestAnalysis(courseId: string, assignmentId: string, versionNo: number, options: {
  method?: 'POST';
  signal?: AbortSignal;
} = {}) {
  return api<Analysis>(`/courses/${courseId}/assignments/${assignmentId}/versions/${versionNo}/ai-analysis`, options);
}
