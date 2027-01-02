import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGradeStatus, gradeStatusLabels } from '../src/modules/experiment/gradeStatus.ts';

const empty = Object.freeze({ highestScore: null, latestScore: null, submissionCount: 0 });

test('distinguishes no formal submissions from formal records without scores', () => {
  assert.equal(classifyGradeStatus(empty), 'notSubmitted');
  assert.equal(classifyGradeStatus({ ...empty, submissionCount: 1 }), 'noScore');
  assert.equal(classifyGradeStatus({ ...empty, submissionCount: 4 }), 'noScore');
});

test('keeps an earlier valid highest score when the latest record has no score', () => {
  assert.equal(classifyGradeStatus({ ...empty, submissionCount: 2, highestScore: 85.5 }), 'highestOnly');
  assert.equal(classifyGradeStatus({ ...empty, submissionCount: 2, highestScore: 0 }), 'highestZeroOnly');
});

test('identifies zero as a valid latest score under both highest-score relationships', () => {
  assert.equal(classifyGradeStatus({ highestScore: 0, latestScore: 0, submissionCount: 1 }), 'latestZeroMatchesHighest');
  assert.equal(classifyGradeStatus({ highestScore: 42, latestScore: 0, submissionCount: 2 }), 'latestZeroBelowHighest');
  assert.match(gradeStatusLabels.latestZeroMatchesHighest, /有效 0 分/);
  assert.match(gradeStatusLabels.latestZeroBelowHighest, /有效 0 分/);
});

test('compares scores as received, including fractional scores and the maximum score', () => {
  assert.equal(classifyGradeStatus({ highestScore: 100, latestScore: 99.99, submissionCount: 2 }), 'belowHighest');
  assert.equal(classifyGradeStatus({ highestScore: 0.01, latestScore: 0.01, submissionCount: 1 }), 'matchesHighest');
  assert.equal(classifyGradeStatus({ highestScore: 100, latestScore: 100, submissionCount: 2 }), 'matchesHighest');
});

test('uses an indeterminate status for missing or invalid counts', () => {
  assert.equal(classifyGradeStatus({ highestScore: null, latestScore: null }), 'unavailable');
  for (const submissionCount of [null, '0', -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(classifyGradeStatus({ ...empty, submissionCount }), 'unavailable');
  }
});

test('does not coerce missing or malformed scores into null or zero', () => {
  assert.equal(classifyGradeStatus({ latestScore: null, submissionCount: 0 }), 'unavailable');
  assert.equal(classifyGradeStatus({ highestScore: 70, submissionCount: 2 }), 'unavailable');
  for (const value of [undefined, '0', '', false, NaN, -Infinity, Infinity, -0.01, 100.01]) {
    assert.equal(classifyGradeStatus({ ...empty, submissionCount: 1, highestScore: value }), 'unavailable');
    assert.equal(classifyGradeStatus({ ...empty, submissionCount: 1, latestScore: value }), 'unavailable');
  }
});

test('does not infer a result from contradictory aggregates', () => {
  assert.equal(classifyGradeStatus({ ...empty, highestScore: 0 }), 'unavailable');
  assert.equal(classifyGradeStatus({ ...empty, latestScore: 0 }), 'unavailable');
  assert.equal(classifyGradeStatus({ highestScore: null, latestScore: 0, submissionCount: 2 }), 'unavailable');
  assert.equal(classifyGradeStatus({ highestScore: 70, latestScore: 70.01, submissionCount: 2 }), 'unavailable');
});
