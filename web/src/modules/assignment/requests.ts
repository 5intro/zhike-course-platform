import { api } from '../../shared/http/client.ts';
import { assignmentPath, type Submission, type SubmitInput } from './model.ts';

export function submitAssignment(courseId: string, id: string, input: SubmitInput) {
  return api<Submission>(`${assignmentPath(courseId)}/${id}/submissions`, { method: 'POST', body: input });
}
