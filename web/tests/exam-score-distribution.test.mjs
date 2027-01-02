import assert from 'node:assert/strict';
import test from 'node:test';
import { buildScoreDistribution } from '../src/modules/exam/scoreDistribution.ts';

const labels = ['<60', '60–69.99', '70–79.99', '80–89.99', '90–100'];

function statistics(counts = [1, 0, 2, 1, 0], graded = 4) {
  return {
    expected: 30,
    participated: graded + 7,
    absent: 2,
    inProgress: 2,
    pending: 5,
    graded,
    average: null,
    passRate: null,
    distribution: labels.map((label, index) => ({ label, count: counts[index] })),
  };
}

test('uses only graded as the denominator and preserves the supplied bands and counts', () => {
  const data = statistics();
  const view = buildScoreDistribution(data);
  assert.equal(view.status, 'valid');
  assert.equal(view.pending, 5);
  assert.equal(view.graded, 4);
  assert.deepEqual(view.rows.map(({ label }) => label), labels);
  assert.deepEqual(view.rows.map(({ count }) => count), [1, 0, 2, 1, 0]);
  assert.deepEqual(view.rows.map(({ share }) => share.label), ['25%', '0%', '50%', '25%', '0%']);

  const reversed = buildScoreDistribution({ ...data, distribution: [...data.distribution].reverse() });
  assert.deepEqual(reversed.rows, [...view.rows].reverse());
  assert.deepEqual(data.distribution.map(({ label }) => label), labels);
});

test('shows the five zero counts without ratios when nobody has been graded', () => {
  const view = buildScoreDistribution(statistics([0, 0, 0, 0, 0], 0));
  assert.equal(view.status, 'valid');
  assert.equal(view.graded, 0);
  assert.equal(view.pending, 5);
  assert.deepEqual(view.rows, labels.map((label) => ({ label, count: 0, share: null })));
});

test('uses an exact full-width bar for a single occupied band', () => {
  const view = buildScoreDistribution({ ...statistics([0, 0, 0, 0, 4]), pending: 0 });
  assert.equal(view.status, 'valid');
  assert.equal(view.pending, 0);
  assert.deepEqual(view.rows.map(({ share }) => share), [
    ...Array(4).fill({ percent: 0, label: '0%' }),
    { percent: 100, label: '100%' },
  ]);
});

test('withholds all ratios if the sum is lower or higher than graded, including graded zero', () => {
  for (const graded of [3, 5, 0]) {
    assert.deepEqual(buildScoreDistribution(statistics(undefined, graded)), { status: 'mismatch', pending: 5 });
  }
});

test('rejects negative, fractional, non-finite, unsafe and non-numeric counts', () => {
  for (const value of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '4', null, undefined]) {
    const data = statistics();
    assert.deepEqual(buildScoreDistribution({ ...data, graded: value }), { status: 'invalid', pending: 5 });
    assert.deepEqual(buildScoreDistribution({ ...data, pending: value }), { status: 'invalid', pending: null });
    assert.deepEqual(buildScoreDistribution(statistics([value, 0, 2, 1, 0])), { status: 'invalid', pending: 5 });
  }
  assert.deepEqual(buildScoreDistribution(null), { status: 'invalid', pending: null });
});

test('rejects missing, extra, duplicated and unrecognized bands', () => {
  const data = statistics();
  const bands = data.distribution;
  for (const distribution of [
    null,
    {},
    [],
    bands.slice(1),
    [...bands, { label: '其他', count: 0 }],
    [bands[1], ...bands.slice(1)],
    [{ ...bands[0], label: '0–59' }, ...bands.slice(1)],
    [null, ...bands.slice(1)],
  ]) {
    assert.deepEqual(buildScoreDistribution({ ...data, distribution }), { status: 'invalid', pending: 5 });
  }
});

test('rounds percentages to one decimal with exact half-up ties and uses raw shares for bar width', () => {
  const view = buildScoreDistribution(statistics([124, 125, 126, 1625, 0], 2000));
  assert.equal(view.status, 'valid');
  assert.deepEqual(view.rows.map(({ share }) => share.label), ['6.2%', '6.3%', '6.3%', '81.3%', '0%']);
  assert.equal(view.rows[1].share.percent, 6.25);
});

test('positive and partial shares near the extremes never read as exact zero or one hundred', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const view = buildScoreDistribution(statistics([1, 0, 0, 0, max - 1], max));
  assert.equal(view.status, 'valid');
  assert.equal(view.rows[0].share.label, '<0.1%');
  assert.ok(view.rows[0].share.percent > 0);
  assert.equal(view.rows[4].share.label, '>99.9%');
  assert.ok(view.rows[4].share.percent < 100);
  assert.deepEqual(buildScoreDistribution(statistics([2, 0, 0, 0, max], max)), { status: 'mismatch', pending: 5 });
});
