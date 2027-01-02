import assert from 'node:assert/strict';
import test from 'node:test';
import {
  beijingDateInput, checkCases, experimentBadge, formatScore, fromBeijingDateInput,
  pollHistory, pollSubmission, requestFor, SOURCE_LIMIT, utf8Size,
} from '../src/modules/experiment/model.ts';

test('experiment window uses server time and closes exactly at the deadline', () => {
  const experiment = { status: 'PUBLISHED', opensAt: '2027-01-02T01:00:00Z', closesAt: '2027-01-02T03:00:00Z' };
  assert.equal(experimentBadge({ ...experiment, serverTime: '2027-01-02T00:59:59.999Z' }).label, '待开放');
  assert.equal(experimentBadge({ ...experiment, serverTime: experiment.opensAt }).label, '进行中');
  assert.equal(experimentBadge({ ...experiment, serverTime: experiment.closesAt }).label, '已截止');
  assert.equal(experimentBadge({ ...experiment, status: 'DRAFT' }).label, '草稿');
});

test('editor dates round-trip between UTC instants and Shanghai display across midnight', () => {
  assert.equal(beijingDateInput('2027-01-01T18:02:17Z'), '2027-01-02T02:02:17');
  assert.equal(fromBeijingDateInput('2027-01-02T02:02:17'), '2027-01-01T18:02:17.000Z');
});

test('multibyte limits follow transmitted UTF-8 bytes and preserve empty testcase text', () => {
  assert.equal(utf8Size('中'.repeat(21_846)), SOURCE_LIMIT + 2);
  const valid = { visibility: 'PUBLIC', stdin: '', expectedOutput: '' };
  assert.equal(checkCases([valid]), null);
  assert.match(checkCases([{ ...valid, expectedOutput: '中'.repeat(21_846) }]), /用例 1/);
  const largeCase = { ...valid, stdin: 'a'.repeat(128 * 1024), expectedOutput: 'b'.repeat(64 * 1024) };
  assert.match(checkCases([largeCase, largeCase, largeCase]), /合计/);
});

test('result polling ends for each terminal outcome and never reports missing score as zero', () => {
  assert.equal(pollSubmission({ status: 'QUEUED', pollAfterMs: 100 }), 1000);
  assert.equal(pollSubmission({ status: 'COMPILING', pollAfterMs: null }), 2000);
  const terminal = ['COMPLETED', 'INFRA_FAILED', 'CANCELLED'].map(status => ({ status, pollAfterMs: 1000 }));
  assert.equal(pollHistory(terminal), false);
  assert.equal(pollHistory([...terminal, { status: 'RUNNING', pollAfterMs: 1500 }]), 1500);
  assert.equal(formatScore(null), '—');
  assert.equal(formatScore(0), '0.00');
});

test('retry keeps the idempotency key only while submission intent is identical', () => {
  let count = 0;
  const key = () => `request-${++count}`;
  const value = { experimentVersionId: '12', kind: 'FORMAL', source: 'return 0;' };
  const original = requestFor(undefined, value, key);
  assert.strictEqual(requestFor(original, { ...value }, key), original);
  assert.notEqual(requestFor(original, { ...value, kind: 'SAMPLE' }, key).key, original.key);
  assert.notEqual(requestFor(original, { ...value, experimentVersionId: '13' }, key).key, original.key);
});
