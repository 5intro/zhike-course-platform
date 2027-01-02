import type { Answer } from './model';

const IDLE_SAVE_MS = 850;
const MAX_SAVE_WAIT_MS = 2500;

export interface DraftAnswer {
  answer: Answer | null;
  version: number;
  revision: number;
  queuedAt: number;
  editedAt: number;
}

export type DraftAnswers = Record<string, DraftAnswer>;

export function updateDraft(
  drafts: DraftAnswers, id: string, answer: Answer | null, version: number, revision: number, now: number,
): DraftAnswers {
  const previous = drafts[id];
  return { ...drafts, [id]: {
    answer, version: previous?.version ?? version, revision,
    queuedAt: previous?.queuedAt ?? now, editedAt: now,
  } };
}

export function acknowledgeDraft(drafts: DraftAnswers, id: string, revision: number, version: number): DraftAnswers {
  const latest = drafts[id];
  if (!latest) return drafts;
  const next = { ...drafts };
  if (latest.revision === revision) delete next[id];
  else next[id] = { ...latest, version };
  return next;
}

export function autosaveDeadline(drafts: DraftAnswers): number {
  const edits = Object.values(drafts);
  const first = Math.min(...edits.map(draft => draft.queuedAt));
  const latest = Math.max(...edits.map(draft => draft.editedAt));
  return Math.min(first + MAX_SAVE_WAIT_MS, latest + IDLE_SAVE_MS);
}
