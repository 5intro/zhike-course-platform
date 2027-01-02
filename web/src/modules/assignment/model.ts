import { ApiError } from '../../shared/http/client.ts';

export function requiresDraftReview(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.code === 'ASSIGNMENT_DRAFT_REVIEW_REQUIRED';
}

export type AssignmentStatus = 'DRAFT' | 'SCHEDULED' | 'OPEN' | 'CLOSED';

export const assignmentStatus = {
  DRAFT: { label: '草稿' },
  SCHEDULED: { label: '待开放', color: 'blue' },
  OPEN: { label: '可提交', color: 'green' },
  CLOSED: { label: '已截止' },
} satisfies Record<AssignmentStatus, { label: string; color?: string }>;

export interface Summary {
  id: string;
  title: string;
  status: AssignmentStatus;
  opensAt: string;
  dueAt: string;
}

export interface Version {
  versionNo: number;
  title: string;
  requirements: string;
  opensAt: string;
  dueAt: string;
  reason: string;
  createdAt: string;
  publishedAt: string | null;
}

export interface Draft {
  id: string;
  draft: Version;
  publishedVersion: number | null;
  status: AssignmentStatus;
  canEdit: boolean;
  classIds: string[];
  knowledgeIds: string[];
  recipientCount: number;
  submittedCount: number;
}

export interface DraftInput {
  expectedVersion: number;
  title: string;
  requirements: string;
  opensAt: string;
  dueAt: string;
  reason: string;
  classIds: string[];
  knowledgeIds: string[];
}

export function draftTargets(current: Draft) {
  return {
    opensAt: shanghaiInput(current.draft.opensAt),
    dueAt: shanghaiInput(current.draft.dueAt),
    classIds: current.classIds,
  };
}

export function rebaseDraft(input: DraftInput, current?: Draft): DraftInput {
  const targets = current?.publishedVersion != null ? draftTargets(current) : input;
  return {
    ...input,
    expectedVersion: current?.draft.versionNo ?? 0,
    opensAt: targets.opensAt,
    dueAt: targets.dueAt,
    classIds: targets.classIds,
  };
}

export interface LearnerAssignment extends Summary {
  versionNo: number;
  requirements: string;
  canSubmit: boolean;
}

export interface Submission {
  submissionNo: number;
  assignmentVersionNo: number;
  body: string;
  submittedAt: string;
}

export interface SubmitInput {
  assignmentVersionNo: number;
  requestKey: string;
  body: string;
}

export function submissionAttempt(
  version: number, body: string, previous: SubmitInput | undefined, newKey: () => string,
): SubmitInput {
  const text = body.trim();
  if (previous?.assignmentVersionNo === version && previous.body === text) return previous;
  return { assignmentVersionNo: version, body: text, requestKey: newKey() };
}

export function shanghaiInput(instant: string) {
  return new Date(Date.parse(instant) + 8 * 60 * 60 * 1000).toISOString().slice(0, 23);
}

export function shanghaiInstant(value: string) {
  return new Date(value + '+08:00').toISOString();
}

const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Shanghai' });
export const showTime = (value: string) => dateTime.format(new Date(value));
export const assignmentPath = (courseId: string) => `/courses/${courseId}/assignments`;
