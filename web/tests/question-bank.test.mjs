import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, clearCsrf } from '../src/shared/http/client.ts';
import { createQuestion, getCatalog, getPreview, getQuestions, renameType } from '../src/modules/question/api.ts';
import { answerLabel, initialAnswer } from '../src/modules/question/model.ts';

const fetchBefore = globalThis.fetch;
const json = (body, status = 200) => Response.json(body, { status });
const base = { difficulty: 'EASY', stem: '题干' };
const options = [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }];
beforeEach(clearCsrf);
after(() => { globalThis.fetch = fetchBefore; clearCsrf(); });

test('catalog, filters and preview stay course scoped and forward cancellation', async () => {
  const { signal } = new AbortController();
  const urls = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(init.signal, signal);
    assert.equal(init.credentials, 'same-origin');
    urls.push(url);
    return json({ data: {} });
  };
  await getCatalog('42', signal);
  await getQuestions('42', { page: 2, q: '甲&乙', typeCode: 'MULTI_CHOICE', difficulty: 'HARD' }, signal);
  await getPreview('42', '7', signal);
  assert.deepEqual(urls, [
    '/api/v1/courses/42/question-types',
    '/api/v1/questions?courseId=42&page=2&pageSize=20&q=%E7%94%B2%26%E4%B9%99&typeCode=MULTI_CHOICE&difficulty=HARD',
    '/api/v1/questions/7?courseId=42',
  ]);
});

test('create sends four answer shapes, omits stale options and uses shared CSRF', async () => {
  const bodies = [];
  globalThis.fetch = async (url, init) => {
    if (url.endsWith('/csrf')) return json({ data: { headerName: 'X-CSRF-TOKEN', token: 'test' } });
    assert.equal(url, '/api/v1/questions');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.get('X-CSRF-TOKEN'), 'test');
    bodies.push(JSON.parse(init.body));
    return json({ data: { id: '7' } });
  };
  for (const [typeCode, answer] of [['SINGLE_CHOICE', 'A'], ['MULTI_CHOICE', ['A', 'B']],
    ['TRUE_FALSE', false], ['SHORT_ANSWER', '参考答案']]) {
    await createQuestion('42', { ...base, typeCode, options, answer });
  }
  assert.deepEqual(bodies.map(body => body.answer), [['A'], ['A', 'B'], false, '参考答案']);
  assert.deepEqual(bodies.map(body => body.options), [options, options, undefined, undefined]);
  assert.ok(bodies.every(body => body.courseId === '42'));
  assert.equal(answerLabel(false), '错误');
  assert.equal(answerLabel(['A', 'B']), 'A、B');
  assert.deepEqual(initialAnswer('SHORT_ANSWER'), {});
});

test('invalid answer preserves field feedback and a failed write is not replayed', async () => {
  let writes = 0;
  globalThis.fetch = async url => {
    if (url.endsWith('/csrf')) return json({ data: { headerName: 'X-CSRF-TOKEN', token: 'test' } });
    writes++;
    return json({ code: 'INVALID_INPUT', fieldErrors: { answer: '请选择正确答案' } }, 400);
  };
  await assert.rejects(createQuestion('42', { ...base, typeCode: 'SINGLE_CHOICE', options, answer: 'C' }),
    error => error instanceof ApiError && error.fieldErrors.answer === '请选择正确答案');
  assert.equal(writes, 1);
});

test('renaming sends only the display name and preview denial stays an error', async () => {
  globalThis.fetch = async (url, init) => {
    if (url.endsWith('/csrf')) return json({ data: { headerName: 'X-CSRF-TOKEN', token: 'test' } });
    if (init.method === 'PATCH') {
      assert.equal(url, '/api/v1/courses/42/question-types/MULTI_CHOICE');
      assert.deepEqual(JSON.parse(init.body), { displayName: '多项选择' });
      return json({ data: {} });
    }
    return json({ code: 'NOT_FOUND', message: '不可见' }, 404);
  };
  await renameType('42', { typeCode: 'MULTI_CHOICE', displayName: '多项选择' });
  await assert.rejects(getPreview('42', '7', new AbortController().signal), { status: 404 });
});
