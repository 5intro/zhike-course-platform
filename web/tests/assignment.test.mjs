import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/shared/http/client.ts';
import { rebaseDraft, requiresDraftReview, shanghaiInput, shanghaiInstant, submissionAttempt } from '../src/modules/assignment/model.ts';

test('retry reuses the request key, and a deliberate resubmission uses a new key', () => {
  let sequence = 0;
  const newKey = () => String(++sequence);
  const first = submissionAttempt(3, '  合成文本  ', undefined, newKey);
  assert.deepEqual(first, { assignmentVersionNo: 3, requestKey: '1', body: '合成文本' });
  assert.equal(submissionAttempt(3, '合成文本', first, newKey), first);
  assert.equal(submissionAttempt(3, '合成文本', undefined, newKey).requestKey, '2');
  assert.equal(submissionAttempt(3, '改过的正文', first, newKey).requestKey, '3');
  assert.equal(submissionAttempt(4, '合成文本', first, newKey).requestKey, '4');
});

test('Shanghai assignment time round-trips to an absolute instant at the millisecond boundary', () => {
  const instant = '2027-01-01T15:59:59.999Z';
  assert.equal(shanghaiInput(instant), '2027-01-01T23:59:59.999');
  assert.equal(shanghaiInstant(shanghaiInput(instant)), instant);
  assert.equal(shanghaiInstant('2027-01-02T00:00'), '2027-01-01T16:00:00.000Z');
});

test('a checked server revision preserves local edits and adopts the new expected version', () => {
  const local = {
    expectedVersion: 2, title: '我的标题', requirements: '未保存要求', reason: '我的修订',
    opensAt: '2027-01-02T10:00', dueAt: '2027-01-02T11:00', classIds: ['4'], knowledgeIds: ['5'],
  };
  const latest = {
    draft: { versionNo: 3, opensAt: '2027-01-02T04:00:00Z', dueAt: '2027-01-02T05:00:00Z' },
    publishedVersion: null, classIds: ['6'],
  };
  assert.deepEqual(rebaseDraft(local, latest), { ...local, expectedVersion: 3 });
  assert.deepEqual(rebaseDraft(local, { ...latest, publishedVersion: 3 }), {
    ...local, expectedVersion: 3, opensAt: '2027-01-02T12:00:00.000', dueAt: '2027-01-02T13:00:00.000', classIds: ['6'],
  });
  assert.equal(local.expectedVersion, 2);
});

test('publish preconditions leave an editable draft available', () => {
  assert.equal(requiresDraftReview(new ApiError(409, 'CONFLICT', '仅开放课程可以发布作业')), false);
  assert.equal(requiresDraftReview(new ApiError(409, 'CONFLICT', '截止时间已过')), false);
  assert.equal(requiresDraftReview(new ApiError(503, 'ASSIGNMENT_RELEASE_UNAVAILABLE', '发布依赖尚未接通')), false);
});

test('draft conflicts require review when the server marks the snapshot or write state stale', () => {
  const code = 'ASSIGNMENT_DRAFT_REVIEW_REQUIRED';
  assert.equal(requiresDraftReview(new ApiError(409, code, '草稿已有更新')), true);
  assert.equal(requiresDraftReview(new ApiError(409, code, '题面修订须保留已发布的班级和时间')), true);
  assert.equal(requiresDraftReview(new ApiError(409, code, '归档课程只读')), true);
  assert.equal(requiresDraftReview(null), false);
});
