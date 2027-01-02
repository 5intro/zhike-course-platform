import test from 'node:test';
import assert from 'node:assert/strict';
import { homeFor, sectionForPath, visibleSections } from '../src/app/navigation.ts';
import { failurePolicy } from '../src/shared/ui/feedbackPolicy.ts';
import { ApiError } from '../src/shared/http/client.ts';

const paths = (role, mustChangePassword) =>
  visibleSections(role, mustChangePassword).map(section => section.path);

test('each role lands on an available page and sees only its own entries', () => {
  assert.deepEqual(paths('ADMIN'), ['/admin/users', '/account']);
  assert.deepEqual(paths('STUDENT'), ['/courses', '/exams', '/account']);
  assert.deepEqual(paths('TEACHER'), ['/courses', '/exams', '/classes', '/student-imports', '/account']);
  for (const role of ['ADMIN', 'TEACHER', 'STUDENT']) {
    assert.ok(paths(role).includes(homeFor(role)));
    assert.ok(sectionForPath(homeFor(role)).roles.includes(role));
  }
});

test('initial password change leaves only account navigation', () => {
  for (const role of ['ADMIN', 'TEACHER', 'STUDENT']) {
    assert.deepEqual(paths(role, true), ['/account']);
    assert.equal(homeFor(role, true), '/account');
  }
});

test('section selection respects path boundaries and deep links', () => {
  assert.equal(sectionForPath('/courses/42')?.path, '/courses');
  assert.equal(sectionForPath('/exams/5/attempts/9')?.path, '/exams');
  assert.equal(sectionForPath('/exams/5')?.roles.includes('ADMIN'), false);
  assert.equal(sectionForPath('/Classes/03/')?.path, '/classes');
  assert.equal(sectionForPath('/classes-extra'), undefined);
  assert.equal(sectionForPath('/admin/users')?.roles.includes('STUDENT'), false);
  assert.equal(sectionForPath('/classes/42')?.roles.includes('STUDENT'), false);
});

test('permission and visibility failures do not suggest blind retries', () => {
  const failure = status => failurePolicy(new ApiError(status, 'TEST', '测试'));
  for (const status of [401, 403, 404]) assert.equal(failure(status).retry, false);
  assert.equal(failure(404).title, '内容不存在或不可见');
  assert.equal(failure(409).retry, true);
  assert.equal(failure(503).retry, true);
  assert.equal(failurePolicy(new Error('offline')).retry, true);
});
