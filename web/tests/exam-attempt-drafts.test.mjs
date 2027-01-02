import test from 'node:test';
import assert from 'node:assert/strict';
import { acknowledgeDraft, autosaveDeadline, updateDraft } from '../src/modules/exam/attemptDrafts.ts';

test('continuous edits preserve the first unsaved deadline across questions', () => {
  let drafts = updateDraft({}, '11', { text: 'start' }, 0, 1, 0);
  assert.equal(autosaveDeadline(drafts), 850);
  for (let index = 1; index <= 6; index++) {
    const now = index * 400;
    drafts = updateDraft(drafts, index % 2 === 0 ? '22' : '11', { text: String(now) }, 0, index + 1, now);
    assert.equal(autosaveDeadline(drafts), Math.min(now + 850, 2500));
  }
  assert.equal(autosaveDeadline(drafts), 2500);
});

test('an acknowledged older write retains the latest answer with the new server version', () => {
  const first = updateDraft({}, '11', { text: 'before' }, 2, 1, 50);
  const newer = updateDraft(first, '11', null, 2, 2, 500);
  const retained = acknowledgeDraft(newer, '11', 1, 3);
  assert.deepEqual(retained['11'], { answer: null, version: 3, revision: 2, queuedAt: 50, editedAt: 500 });
  assert.deepEqual(acknowledgeDraft(retained, '11', 2, 4), {});
});

test('saving the oldest question allows the remaining question its own quiet window', () => {
  const first = updateDraft({}, '11', { text: 'one' }, 0, 1, 0);
  const second = updateDraft(first, '22', { text: 'two' }, 0, 2, 2400);
  assert.equal(autosaveDeadline(second), 2500);
  assert.equal(autosaveDeadline(acknowledgeDraft(second, '11', 1, 1)), 3250);
});
