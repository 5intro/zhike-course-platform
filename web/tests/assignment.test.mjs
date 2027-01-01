import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shanghaiInput, shanghaiInstant, submissionAttempt } from '../src/modules/assignment/model.ts';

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
