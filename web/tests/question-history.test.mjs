import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { historyPageQuery, historyVersionQuery } from '../src/modules/question/api.ts';
import { answerLabel } from '../src/modules/question/model.ts';

const fetchBefore = globalThis.fetch;
const scope = { userId: '5', courseId: '42', id: '7' };
const createdAt = '2027-01-01T08:00:00Z';
after(() => { globalThis.fetch = fetchBefore; });

test('history pages carry the original boundary and request metadata without answers', async () => {
  const { signal } = new AbortController();
  const requests = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(init.signal, signal);
    assert.equal(init.credentials, 'same-origin');
    const parsed = new URL(url, 'https://test.invalid');
    requests.push(parsed.pathname + parsed.search);
    return Response.json({ data: {
      items: [{ version: 3, difficulty: 'EASY', createdAt }],
      page: Number(parsed.searchParams.get('page')), pageSize: 20, total: 21, beforeVersion: 24,
    } });
  };
  const first = await historyPageQuery(scope, 1).queryFn({ signal });
  const next = await historyPageQuery(scope, 2, first.beforeVersion).queryFn({ signal });
  assert.deepEqual(next.items, [{ version: 3, difficulty: 'EASY', createdAt }]);
  assert.deepEqual(requests, [
    '/api/v1/questions/7/versions?courseId=42&page=1&pageSize=20',
    '/api/v1/questions/7/versions?courseId=42&page=2&pageSize=20&beforeVersion=24',
  ]);
});

test('preview keeps the requested old version and rejects a cross-course request', async () => {
  const { signal } = new AbortController();
  globalThis.fetch = async (url, init) => {
    assert.equal(init.signal, signal);
    if (url === '/api/v1/questions/7/versions/2?courseId=42') {
      return Response.json({ data: {
        id: '7', version: 2, stem: '原题干', difficulty: 'EASY', typeCode: 'TRUE_FALSE',
        content: { answer: false }, explanation: '旧解析', createdAt,
      } });
    }
    assert.equal(url, '/api/v1/questions/7/versions/2?courseId=43');
    return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
  };

  const old = await historyVersionQuery(scope, 2).queryFn({ signal });
  assert.equal(old.version, 2);
  assert.equal(old.stem, '原题干');
  assert.equal(answerLabel(old.content.answer), '错误');
  await assert.rejects(historyVersionQuery({ ...scope, courseId: '43' }, 2).queryFn({ signal }), { status: 404 });
});

test('query options keep answers isolated by teacher, course, question and version', () => {
  const previous = historyVersionQuery(scope, 2);
  const variants = [
    historyVersionQuery({ ...scope, userId: '6' }, 2),
    historyVersionQuery({ ...scope, courseId: '43' }, 2),
    historyVersionQuery({ ...scope, id: '8' }, 2),
    historyVersionQuery(scope, 3),
    historyPageQuery(scope, 2),
  ];
  for (const item of variants) {
    assert.notDeepEqual(item.queryKey, previous.queryKey);
    assert.equal(item.placeholderData, undefined);
    assert.equal(item.gcTime, 0);
  }
  assert.notDeepEqual(historyPageQuery(scope, 1, 2).queryKey, historyPageQuery(scope, 1, 3).queryKey);
  assert.notDeepEqual(previous.queryKey, ['question-preview', scope.userId, scope.courseId, scope.id]);
  assert.equal(previous.staleTime, 0);
  assert.equal(previous.retry, false);
});

test('a cancelled preview cannot publish an answer after switching teacher and course', async () => {
  const previous = new AbortController();
  const delayed = Promise.withResolvers();
  const nextScope = { ...scope, userId: '6', courseId: '43' };
  globalThis.fetch = (url, init) => {
    assert.equal(init.cache, 'no-store');
    if (url === '/api/v1/questions/7/versions/2?courseId=42') {
      assert.equal(init.signal, previous.signal);
      return delayed.promise;
    }
    assert.equal(url, '/api/v1/questions/7/versions/2?courseId=43');
    return Promise.resolve(Response.json({ data: { content: { answer: '新课程答案' } } }));
  };

  const oldResult = historyVersionQuery(scope, 2).queryFn({ signal: previous.signal });
  const cancelled = assert.rejects(oldResult, { name: 'AbortError' });
  previous.abort();
  const current = await historyVersionQuery(nextScope, 2).queryFn({ signal: new AbortController().signal });
  delayed.resolve(Response.json({ data: { content: { answer: '旧课程答案' } } }));
  await cancelled;
  assert.equal(current.content.answer, '新课程答案');
});

test('the history contract separates answer-free list items from teacher-only preview content', () => {
  const { paths, components: { schemas } } = JSON.parse(
    readFileSync(new URL('../../contracts/openapi.json', import.meta.url), 'utf8'));
  const page = paths['/questions/{id}/versions'];
  const detail = paths['/questions/{id}/versions/{version}'];
  for (const route of [page, detail]) {
    assert.deepEqual(Object.keys(route), ['get']);
    assert.deepEqual(route.get.security, [{ session: [] }]);
    assert.ok(route.get.responses[400] && route.get.responses[401] && route.get.responses[404]);
  }
  assert.equal(page.get.responses[200].content['application/json'].schema.properties.data.$ref,
    '#/components/schemas/QuestionHistoryPage');
  assert.equal(detail.get.responses[200].content['application/json'].schema.properties.data.$ref,
    '#/components/schemas/QuestionHistoricalVersion');
  assert.deepEqual(Object.keys(schemas.QuestionRevisionSummary.properties), ['version', 'difficulty', 'createdAt']);
  assert.equal(schemas.QuestionRevisionSummary.additionalProperties, false);
  assert.equal(schemas.QuestionHistoryPage.properties.items.maxItems, 100);
  assert.ok(schemas.QuestionHistoricalVersion.required.includes('content'));
  assert.equal(schemas.QuestionHistoricalVersion.properties.status, undefined);
  assert.deepEqual(schemas.QuestionHistoricalVersion.allOf, schemas.QuestionDetail.allOf);
});
