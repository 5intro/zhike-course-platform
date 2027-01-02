import test from 'node:test';
import assert from 'node:assert/strict';
import {
  courseQuestionPath, courseQuestionRoute, questionCourseEntry, questionCoursesEmptyState, questionCoursesPath,
} from '../src/modules/question/navigation.ts';
import { sectionForPath } from '../src/app/navigation.ts';

test('distinct course IDs preserve the existing question route and select the question section', () => {
  assert.equal(courseQuestionRoute, '/courses/:id/questions');
  assert.equal(questionCoursesPath, '/questions');
  for (const id of ['42', '9223372036854775807']) {
    const target = courseQuestionPath(id);
    assert.equal(target, `/courses/${id}/questions`);
    assert.equal(sectionForPath(target)?.path, questionCoursesPath);
  }
  assert.equal(courseQuestionPath('x/y?#'), '/courses/x%2Fy%3F%23/questions');
});

test('draft, open and archived courses all link directly to their own question bank', () => {
  const courses = [
    { id: '42', status: 'DRAFT' },
    { id: '43', status: 'OPEN' },
    { id: '44', status: 'ARCHIVED' },
  ];
  assert.deepEqual(courses.map(questionCourseEntry), [
    { to: '/courses/42/questions', label: '进入题库' },
    { to: '/courses/43/questions', label: '进入题库' },
    { to: '/courses/44/questions', label: '查看只读题库' },
  ]);
});

test('only a genuinely empty authorization list offers the create-course guide', () => {
  const empty = questionCoursesEmptyState('', 0);
  assert.match(empty.description, /创建课程/);
  assert.equal(empty.createGuidePath, '/courses');
  assert.deepEqual(questionCoursesEmptyState('离散数学', 0), { description: '没有找到匹配的课程' });
  for (const search of ['', '离散数学']) {
    assert.deepEqual(questionCoursesEmptyState(search, 15), { description: '本页暂无课程，请选择其他页。' });
  }
});
