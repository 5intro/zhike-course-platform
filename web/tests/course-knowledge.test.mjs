import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionForPath } from '../src/app/navigation.ts';
import { ApiError, api, clearCsrf } from '../src/shared/http/client.ts';
import {
  canWriteGraph, checkGraphAccess, editVersion, graphView, nextGraphCheck, openDraft, restartGraphCheck, retainDraft, workspaceKey,
} from '../src/modules/knowledge/editorPolicy.ts';
import { layoutGraph } from '../src/modules/knowledge/graphLayout.ts';
import { filterGraph } from '../src/modules/knowledge/model.ts';
import { knowledgeAuthRecovery, knowledgePath, knowledgeRoutePattern } from '../src/modules/knowledge/public.ts';
import { createEdge, knowledgeKey, readGraph, readVerifiedGraph, saveChapter, saveNode, removeEdge } from '../src/modules/knowledge/requests.ts';
import { confirmedKnowledgeSession } from '../src/modules/knowledge/sessionRecovery.ts';
import { KnowledgeWriteLock } from '../src/modules/knowledge/writeLock.ts';

test('course graph links and cache keys preserve course and user scope', () => {
  const path = knowledgePath('9007199254740993');
  assert.equal(path, '/courses/9007199254740993/knowledge-graph');
  assert.equal(knowledgeRoutePattern.replace(':id', '9007199254740993'), path);
  assert.deepEqual(sectionForPath(path)?.roles, ['TEACHER', 'STUDENT']);
  assert.notDeepEqual(knowledgeKey('u', '7', 'visit', 0), knowledgeKey('u', '8', 'visit', 0));
  assert.notDeepEqual(knowledgeKey('u', '7', 'visit', 0), knowledgeKey('v', '7', 'visit', 0));
});

test('graph search composes with chapter filtering and keeps edges in the visible subset', () => {
  const graph = {
    courseId: '7', courseStatus: 'OPEN', chapters: [],
    nodes: [
      { id: '11', chapterId: '3', name: 'Node A', description: '数据结构', status: 'ACTIVE', version: 0 },
      { id: '12', chapterId: '3', name: 'Node B', description: '', status: 'INACTIVE', version: 1 },
      { id: '13', chapterId: '4', name: '队列', description: 'Graph topic', status: 'ACTIVE', version: 0 },
    ],
    edges: [
      { id: '1', sourceId: '11', targetId: '12', kind: 'PREREQUISITE' },
      { id: '2', sourceId: '11', targetId: '13', kind: 'RELATED' },
    ],
  };
  const chapter = filterGraph(graph, '3', ' NODE ');
  assert.deepEqual(chapter.nodes.map(node => node.id), ['11', '12']);
  assert.deepEqual(chapter.edges.map(edge => edge.id), ['1']);
  assert.deepEqual(filterGraph(graph, undefined, 'graph').nodes.map(node => node.id), ['13']);
  assert.deepEqual(filterGraph(graph, '3', 'graph'), { nodes: [], edges: [] });
});

test('scoped graph read forwards cancellation and same-origin credentials', async t => {
  const signal = new AbortController().signal;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    assert.equal(path, '/api/v1/courses/7/knowledge-graph');
    assert.equal(request.signal, signal);
    assert.equal(request.credentials, 'same-origin');
    return Response.json({ data: { courseId: '7' } });
  });
  assert.equal((await readGraph('7', signal)).courseId, '7');
});

test('edit submits the original version and course with CSRF and never replays a conflict', async t => {
  clearCsrf();
  t.after(clearCsrf);
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    writes++;
    assert.equal(path, '/api/v1/knowledge-nodes/11');
    assert.equal(request.method, 'PATCH');
    assert.equal(request.headers.get('X-CSRF-TOKEN'), 'test-token');
    assert.deepEqual(JSON.parse(request.body), {
      chapterId: '5', name: '知识点', description: '', status: 'ACTIVE', courseId: '7', version: 3,
    });
    return Response.json({ code: 'CONFLICT', message: '知识点版本已变化' }, { status: 409 });
  });
  await assert.rejects(saveNode('7', { chapterId: '5', name: '知识点', description: '', status: 'ACTIVE' }, {
    id: '11', version: 3,
  }, teacherWrite()), error => error instanceof ApiError && error.status === 409);
  assert.equal(writes, 1);
});

test('deleting an immutable edge id includes the course scope', async t => {
  clearCsrf();
  t.after(clearCsrf);
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    assert.equal(path, '/api/v1/knowledge-edges/25?courseId=7');
    assert.equal(request.method, 'DELETE');
    return Response.json({ data: { deleted: true } });
  });
  assert.deepEqual(await removeEdge('7', '25', teacherWrite()), { deleted: true });
});

test('a failed conflict refresh keeps the editor graph mounted and waits for a confirmed revision', async t => {
  clearCsrf();
  t.after(clearCsrf);
  const draft = { name: '未保存修改', chapterId: '3', description: '草稿', status: 'ACTIVE' };
  const original = {
    courseId: '7', courseStatus: 'OPEN', chapters: [], edges: [],
    nodes: [{ ...draft, id: '11', name: '原名称', version: 3 }],
  };
  const updated = { ...original, nodes: [{ ...original.nodes[0], name: '其他修改', version: 4 }] };
  const writes = [];
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    if (path.endsWith('/knowledge-graph')) {
      if (reads++ === 0) return Response.json({ message: '服务暂不可用' }, { status: 503 });
      return Response.json({ data: updated });
    }
    writes.push(JSON.parse(request.body));
    if (writes.length === 1) return Response.json({ code: 'CONFLICT', message: '知识点已被修改' }, { status: 409 });
    return Response.json({ data: { ...draft, id: '11', version: 5 } });
  });

  let conflict;
  await assert.rejects(saveNode('7', draft, { id: '11', version: 3 }, teacherWrite()), error => {
    conflict = error;
    return error.status === 409;
  });
  const signal = new AbortController().signal;
  const authorized = await checkGraphAccess('7', Promise.resolve(original));
  await assert.rejects(checkGraphAccess('7', readGraph('7', signal)), error => {
    assert.equal(error.status, 503);
    const view = graphView(initialCheck, authorized, error, 'idle');
    assert.equal(view.mode, 'content');
    assert.strictEqual(view.data, original);
    return true;
  });
  assert.deepEqual(editVersion(3, 3, conflict), { blocked: true, confirm: undefined });
  assert.equal(writes.length, 1);

  const latest = await readGraph('7', signal);
  const refreshed = await checkGraphAccess('7', Promise.resolve(latest));
  assert.equal(graphView(initialCheck, refreshed, null, 'idle').mode, 'content');
  const candidate = editVersion(3, latest.nodes[0].version, conflict);
  assert.deepEqual(candidate, { blocked: true, confirm: 4 });
  assert.deepEqual(editVersion(candidate.confirm, 4, null), { blocked: false, confirm: undefined });
  assert.deepEqual(editVersion(candidate.confirm, 5, null), { blocked: true, confirm: 5 });
  assert.deepEqual(editVersion(3, undefined, conflict), { blocked: true, confirm: undefined });
  await saveNode('7', draft, { id: '11', version: candidate.confirm }, teacherWrite());
  assert.deepEqual(writes, [
    { ...draft, courseId: '7', version: 3 }, { ...draft, courseId: '7', version: 4 },
  ]);
});

const initialCheck = { attempt: 0 };
const teacherSession = { id: 'u', role: 'TEACHER', mustChangePassword: false };

function teacherWrite(signal = new AbortController().signal, assertWritable = () => {}) {
  return { user: teacherSession, signal, assertWritable };
}

const emptyGraph = { courseId: '7', courseStatus: 'OPEN', chapters: [], nodes: [], edges: [] };

test('a new graph visit hides cached content after a first-read 503 and restores it only after confirmation', async t => {
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (reads++ === 0) return Response.json({ code: 'DATABASE_UNAVAILABLE' }, { status: 503 });
    return Response.json({ data: emptyGraph });
  });

  const signal = new AbortController().signal;
  const cache = new Map([[readKey(initialCheck, 'old-visit'), await checkGraphAccess('7', Promise.resolve(emptyGraph))]]);
  const current = cache.get(readKey(initialCheck, 'new-visit'));
  assert.equal(current, undefined);
  assert.deepEqual(graphView(initialCheck, current, null, 'fetching'), { mode: 'loading' });
  await assert.rejects(checkGraphAccess('7', readGraph('7', signal)), error => {
    assert.equal(error.status, 503);
    assert.deepEqual(graphView(initialCheck, current, error, 'idle'), { mode: 'failure', error });
    return true;
  });
  const fresh = await checkGraphAccess('7', readGraph('7', signal));
  assert.deepEqual(graphView(initialCheck, fresh, null, 'idle'), { mode: 'content', data: emptyGraph });
});

test('a graph read confirming denial replaces the graph and a later network error cannot expose it', async () => {
  const allowed = await checkGraphAccess('7', Promise.resolve(emptyGraph));
  assert.equal(graphView(initialCheck, allowed, null, 'idle').mode, 'content');
  for (const [status, code] of [[401, 'SESSION_EXPIRED'], [403, 'PASSWORD_CHANGE_REQUIRED'], [404, 'NOT_FOUND']]) {
    const error = new ApiError(status, code, '不可访问');
    const denied = await checkGraphAccess('7', Promise.reject(error));
    assert.deepEqual(graphView(initialCheck, denied, null, 'idle'), { mode: 'failure', error });
    const offline = new TypeError('Failed to fetch');
    assert.deepEqual(graphView(initialCheck, denied, offline, 'idle'), { mode: 'failure', error });
  }
  const wrongCourse = await checkGraphAccess('8', Promise.resolve(emptyGraph));
  assert.equal(graphView(initialCheck, wrongCourse, null, 'idle').mode, 'failure');
  assert.equal(Object.hasOwn(wrongCourse, 'data'), false);
});

test('a CSRF rejection rechecks graph access and allows an explicit retry of the same draft', async t => {
  clearCsrf();
  t.after(clearCsrf);
  const draft = { name: '未保存修改', chapterId: '3', description: '草稿', status: 'ACTIVE' };
  const current = { id: '11', version: 3 };
  const graph = { ...emptyGraph, nodes: [{ ...draft, ...current, name: '原名称' }] };
  let tokens = 0;
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: `token-${++tokens}`, headerName: 'X-CSRF-TOKEN' } });
    if (path.endsWith('/knowledge-graph')) return Response.json({ data: graph });
    writes.push([request.headers.get('X-CSRF-TOKEN'), JSON.parse(request.body)]);
    if (writes.length === 1) {
      return Response.json({ code: 'FORBIDDEN', message: '请求无权执行或安全令牌已过期，请刷新' }, { status: 403 });
    }
    return Response.json({ data: { ...draft, id: current.id, version: 4 } });
  });

  let check;
  await assert.rejects(saveNode('7', draft, current, teacherWrite()), error => {
    check = nextGraphCheck(initialCheck, error);
    assert.equal(check.attempt, 1);
    assert.equal(check.denial, undefined);
    assert.deepEqual(editVersion(3, 3, error), { blocked: false, confirm: undefined });
    return true;
  });
  const signal = new AbortController().signal;
  const scope = workspaceKey('u', 'TEACHER', '7');
  const edit = { ...openDraft(scope, { type: 'node', current: graph.nodes[0] }), fields: draft };
  const verifying = readVerifiedGraph('7', teacherSession, signal);
  assert.equal(graphView(check, undefined, null, 'fetching').mode, 'recheck');
  const verified = await verifying;
  assert.equal(graphView(check, verified, null, 'idle').mode, 'content');
  assert.strictEqual(retainDraft(scope, edit, verified), edit);
  assert.equal(writes.length, 1);
  await saveNode('7', draft, current, teacherWrite());
  const payload = { ...draft, courseId: '7', version: 3 };
  assert.deepEqual(writes, [['token-1', payload], ['token-2', payload]]);
  for (const error of [new ApiError(401, 'SESSION_EXPIRED', '会话过期'),
    new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', '请先修改初始密码')]) {
    const denied = nextGraphCheck(initialCheck, error);
    assert.deepEqual(graphView(denied, verified, null, 'idle'), { mode: 'failure', error });
  }
});

test('a missing relation triggers a course read that distinguishes stale data from revoked access', async t => {
  clearCsrf();
  t.after(clearCsrf);
  let reads = 0;
  const missing = () => Response.json({ code: 'NOT_FOUND', message: '记录不存在或无权访问' }, { status: 404 });
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    if (request.method === 'DELETE') return missing();
    return reads++ === 0 ? Response.json({ data: emptyGraph }) : missing();
  });

  let check;
  await assert.rejects(removeEdge('7', '25', teacherWrite()), error => {
    assert.equal(error.status, 404);
    check = nextGraphCheck(initialCheck, error);
    assert.equal(check.denial, undefined);
    return true;
  });
  const signal = new AbortController().signal;
  const stillAllowed = await readVerifiedGraph('7', teacherSession, signal);
  assert.deepEqual(graphView(check, stillAllowed, null, 'idle'), { mode: 'content', data: emptyGraph });
  const revoked = await readVerifiedGraph('7', teacherSession, signal);
  const view = graphView(check, revoked, null, 'idle');
  assert.equal(view.mode, 'failure');
  assert.equal(view.error.status, 404);
  assert.equal(Object.hasOwn(view, 'data'), false);
});

function readKey(check, visit = 'visit', user = 'u', course = '7') {
  return JSON.stringify(knowledgeKey(user, course, visit, check.attempt));
}

test('a write 404 hides graph and draft until fresh session and graph reads confirm access, even if an older GET completes', async t => {
  clearCsrf();
  t.after(clearCsrf);
  const scope = workspaceKey('u', 'TEACHER', '7');
  const fields = { name: '未保存名称', chapterId: '3', description: '', status: 'ACTIVE' };
  const original = { ...fields, id: '11', name: '原名称', version: 3 };
  const graph = { ...emptyGraph, nodes: [original] };
  const draft = { ...openDraft(scope, { type: 'node', current: original }), fields };
  const cache = new Map();
  const signal = new AbortController().signal;
  let finishOlderRead;
  const olderResponse = new Promise(resolve => { finishOlderRead = resolve; });
  let finishRecheck;
  const recheckResponse = new Promise(resolve => { finishRecheck = resolve; });
  let reads = 0;
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    if (request.method === 'PATCH') {
      writes++;
      return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
    }
    switch (reads++) {
      case 0: return Response.json({ data: graph });
      case 1: return olderResponse;
      case 2: return recheckResponse;
      case 3: throw new TypeError('Failed to fetch');
      default: return Response.json({ data: { ...graph, nodes: [{ ...original, version: 4 }] } });
    }
  });

  async function load(check) {
    const access = await readVerifiedGraph('7', teacherSession, signal);
    cache.set(readKey(check), access);
  }
  function view(check, fetchStatus, error = null) {
    return graphView(check, cache.get(readKey(check)), error, fetchStatus);
  }

  await load(initialCheck);
  const authorized = { status: 'success', fetchStatus: 'idle', data: cache.get(readKey(initialCheck)) };
  assert.equal(canWriteGraph(initialCheck, initialCheck, authorized), true);
  const olderRead = load(initialCheck);
  let check;
  await assert.rejects(saveNode('7', fields, original, teacherWrite(signal)), error => {
    assert.equal(error.status, 404);
    check = nextGraphCheck(initialCheck, error);
    return true;
  });
  const recheck = load(check);
  assert.deepEqual(view(check, 'fetching'), { mode: 'recheck', fetchStatus: 'fetching' });
  finishOlderRead(Response.json({ data: graph }));
  await olderRead;
  assert.equal(view(initialCheck, 'idle').mode, 'content');
  assert.equal(view(check, 'fetching').mode, 'recheck');
  assert.equal(canWriteGraph(initialCheck, check, authorized), false);

  finishRecheck(Response.json({ code: 'DATABASE_UNAVAILABLE' }, { status: 503 }));
  await assert.rejects(recheck, error => {
    assert.equal(error.status, 503);
    assert.deepEqual(view(check, 'idle', error), { mode: 'recheck', fetchStatus: 'idle' });
    assert.equal(canWriteGraph(check, check, { status: 'error', fetchStatus: 'idle' }), false);
    return true;
  });
  assert.deepEqual(view(check, 'paused'), { mode: 'recheck', fetchStatus: 'paused' });
  assert.equal(canWriteGraph(check, check, { status: 'pending', fetchStatus: 'paused' }), false);
  await assert.rejects(load(check), error => {
    assert.equal(view(check, 'idle', error).mode, 'recheck');
    return true;
  });

  const retry = load(check);
  assert.equal(view(check, 'fetching').mode, 'recheck');
  await retry;
  const restored = view(check, 'idle');
  assert.equal(restored.mode, 'content');
  assert.equal(canWriteGraph(check, check, { status: 'success', fetchStatus: 'idle', data: restored }), true);
  assert.strictEqual(retainDraft(scope, draft, restored), draft);
  assert.deepEqual(editVersion(draft.confirmed, restored.data.nodes[0].version, null), { blocked: true, confirm: 4 });
  assert.equal(writes, 1);
});

test('a stale teacher tab clears its draft after a CSRF rejection and a switch to an enrolled student', async t => {
  clearCsrf();
  t.after(clearCsrf);
  const studentSession = { ...teacherSession, id: 'v', role: 'STUDENT' };
  const scope = workspaceKey(teacherSession.id, teacherSession.role, '7');
  const node = { id: '11', chapterId: '3', name: '原名称', description: '', status: 'ACTIVE', version: 3 };
  const graph = { ...emptyGraph, nodes: [node] };
  let draft = { ...openDraft(scope, { type: 'node', current: node }), fields: { name: '教师草稿' } };
  let session = teacherSession;
  let graphReads = 0;
  let edits = 0;
  let switchAfterIdentityRead = false;
  const signal = new AbortController().signal;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    assert.equal(request.credentials, 'same-origin');
    assert.equal(request.cache, 'no-store');
    if (path.endsWith('/me')) {
      assert.equal(request.signal, signal);
      const result = Response.json({ data: session });
      if (switchAfterIdentityRead) session = studentSession;
      return result;
    }
    if (path.endsWith('/auth/csrf')) {
      switchAfterIdentityRead = true;
      return Response.json({ data: { token: session.id, headerName: 'X-CSRF-TOKEN' } });
    }
    if (path.endsWith('/knowledge-graph')) {
      graphReads++;
      return Response.json({ data: graph });
    }
    assert.equal(request.method, 'PATCH');
    assert.equal(request.headers.get('X-CSRF-TOKEN'), teacherSession.id);
    assert.equal(session, studentSession);
    edits++;
    return Response.json({ code: 'FORBIDDEN' }, { status: 403 });
  });

  const authorized = await readVerifiedGraph('7', teacherSession, signal);
  assert.strictEqual(retainDraft(scope, draft, authorized), draft);
  let check;
  await assert.rejects(saveNode('7', { ...node, ...draft.fields }, node, teacherWrite(signal)), error => {
    check = nextGraphCheck(initialCheck, error);
    return error.status === 403;
  });
  const verifying = readVerifiedGraph('7', teacherSession, signal);
  assert.equal(graphView(check, undefined, null, 'fetching').mode, 'recheck');
  const denied = await verifying;
  const view = graphView(check, denied, null, 'idle');
  assert.equal(view.mode, 'failure');
  assert.equal(view.error.code, 'SESSION_CHANGED');
  assert.equal(Object.hasOwn(view, 'data'), false);
  assert.equal(canWriteGraph(check, check, { status: 'success', fetchStatus: 'idle', data: denied }), false);
  draft = retainDraft(scope, draft, denied);
  assert.equal(draft, undefined);
  assert.equal(graphReads, 1);

  // The student can read this same course. The teacher tab still uses its original scope.
  assert.deepEqual(await readVerifiedGraph('7', studentSession, signal), { mode: 'content', data: graph });
  switchAfterIdentityRead = false;
  session = teacherSession;
  const allowedAgain = await readVerifiedGraph('7', teacherSession, signal);
  assert.equal(retainDraft(scope, draft, allowedAgain), undefined);
  assert.equal(edits, 1);
});

test('a graph response cannot finish recheck while the final session read is pending, unavailable, or changed', async t => {
  const check = nextGraphCheck(initialCheck, new ApiError(404, 'NOT_FOUND', '对象不可用'));
  const scope = workspaceKey(teacherSession.id, teacherSession.role, '7');
  const draft = { ...openDraft(scope, { type: 'chapter' }), fields: { name: '未保存章节' } };
  let outcome = teacherSession;
  let sessionReads = 0;
  const finalReadStarted = Promise.withResolvers();
  const finalRead = Promise.withResolvers();
  const signal = new AbortController().signal;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    assert.equal(request.signal, signal);
    if (path.endsWith('/knowledge-graph')) return Response.json({ data: emptyGraph });
    assert.equal(path, '/api/v1/me');
    const reading = sessionReads++;
    if (reading === 1) {
      finalReadStarted.resolve();
      return finalRead.promise;
    }
    return Response.json({ data: reading % 2 === 0 ? teacherSession : outcome });
  });

  const verifying = readVerifiedGraph('7', teacherSession, signal);
  await finalReadStarted.promise;
  assert.equal(graphView(check, undefined, null, 'fetching').mode, 'recheck');
  assert.equal(canWriteGraph(check, check, { status: 'pending', fetchStatus: 'fetching' }), false);
  finalRead.resolve(Response.json({ code: 'DATABASE_UNAVAILABLE' }, { status: 503 }));
  await assert.rejects(verifying, error => {
    assert.equal(error.status, 503);
    assert.equal(graphView(check, undefined, error, 'idle').mode, 'recheck');
    return true;
  });

  const retry = await readVerifiedGraph('7', teacherSession, signal);
  assert.equal(graphView(check, retry, null, 'idle').mode, 'content');
  assert.strictEqual(retainDraft(scope, draft, retry), draft);

  for (const changed of [{ id: 'v' }, { role: 'STUDENT' }, { mustChangePassword: true }]) {
    outcome = { ...teacherSession, ...changed };
    const denied = await readVerifiedGraph('7', teacherSession, signal);
    assert.equal(graphView(check, denied, null, 'idle').mode, 'failure');
    assert.equal(Object.hasOwn(denied, 'data'), false);
    assert.equal(retainDraft(scope, draft, denied), undefined);
  }
});

test('a first save from a stale tab cannot send its draft as another teacher of the same course', async t => {
  clearCsrf();
  t.after(clearCsrf);
  const otherTeacher = { ...teacherSession, id: 'v' };
  const scope = workspaceKey(teacherSession.id, teacherSession.role, '7');
  const node = { id: '11', chapterId: '3', name: '原名称', description: '', status: 'ACTIVE', version: 3 };
  const graph = { ...emptyGraph, nodes: [node] };
  const draft = { ...openDraft(scope, { type: 'node', current: node }), fields: { name: '原账号草稿' } };
  const write = teacherWrite();
  let session = teacherSession;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    calls.push([path.split('/').at(-1), request.method]);
    if (path.endsWith('/me')) return Response.json({ data: session });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: session.id, headerName: 'X-CSRF-TOKEN' } });
    return Response.json({ data: graph });
  });

  const authorized = await readVerifiedGraph('7', teacherSession, write.signal);
  assert.strictEqual(retainDraft(scope, draft, authorized), draft);
  session = otherTeacher;
  await assert.rejects(saveNode('7', { ...node, ...draft.fields }, node, write), error => {
    assert.equal(error.code, 'SESSION_CHANGED');
    const check = nextGraphCheck(initialCheck, error);
    assert.strictEqual(check.denial, error);
    const view = graphView(check, authorized, null, 'fetching');
    assert.deepEqual(view, { mode: 'failure', error });
    assert.equal(retainDraft(scope, draft, view), undefined);
    assert.equal(canWriteGraph(check, check, { status: 'success', fetchStatus: 'idle', data: authorized }), false);
    return true;
  });
  assert.deepEqual(calls, [['me', 'GET'], ['knowledge-graph', 'GET'], ['me', 'GET'], ['me', 'GET']]);
});

test('a session switch during CSRF acquisition prevents a queued write', async t => {
  const otherTeacher = { ...teacherSession, id: 'v' };
  let session = teacherSession;
  const csrfStarted = Promise.withResolvers();
  const csrf = Promise.withResolvers();
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    calls.push(request.method);
    if (path.endsWith('/me')) return Response.json({ data: session });
    if (path.endsWith('/auth/csrf')) {
      csrfStarted.resolve();
      return csrf.promise;
    }
    assert.fail('The write must wait for verified identity');
  });
  const pending = removeEdge('7', '25', teacherWrite());
  await csrfStarted.promise;
  assert.deepEqual(calls, ['GET', 'GET']);
  session = otherTeacher;
  csrf.resolve(Response.json({ data: { token: session.id, headerName: 'X-CSRF-TOKEN' } }));
  await assert.rejects(pending, { code: 'SESSION_CHANGED' });
  assert.deepEqual(calls, ['GET', 'GET', 'GET']);
});

test('cancellation while waiting for CSRF prevents an old workspace from sending a write', async t => {
  const writes = new AbortController();
  const csrfStarted = Promise.withResolvers();
  const csrf = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    assert.equal(request.signal, writes.signal);
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) {
      csrfStarted.resolve();
      return csrf.promise;
    }
    assert.fail('A cancelled workspace must not send the write');
  });
  const pending = removeEdge('7', '25', teacherWrite(writes.signal));
  await csrfStarted.promise;
  writes.abort();
  csrf.resolve(Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } }));
  await assert.rejects(pending, { name: 'AbortError' });
});

test('a prepared write checks current graph permission again before sending the payload', async t => {
  let check = initialCheck;
  const graph = { status: 'success', fetchStatus: 'idle', data: { mode: 'content', data: emptyGraph } };
  const csrfStarted = Promise.withResolvers();
  const csrf = Promise.withResolvers();
  const write = teacherWrite(undefined, () => {
    if (!canWriteGraph(initialCheck, check, graph)) throw new Error('课程当前不可编辑');
  });
  t.mock.method(globalThis, 'fetch', async path => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) {
      csrfStarted.resolve();
      return csrf.promise;
    }
    assert.fail('A stale access check must not send the write');
  });
  const pending = removeEdge('7', '25', write);
  await csrfStarted.promise;
  check = nextGraphCheck(check, new ApiError(404, 'NOT_FOUND', '课程或对象不可用'));
  csrf.resolve(Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } }));
  await assert.rejects(pending, { message: '课程当前不可编辑' });
});

test('confirmed revocation clears the draft and successful reads in another scope cannot recover it', async () => {
  const scope = workspaceKey('u', 'TEACHER', '7');
  const node = { id: '11', chapterId: '3', name: '原名称', description: '', status: 'ACTIVE', version: 3 };
  const draft = { ...openDraft(scope, { type: 'node', current: node }), fields: { name: '课程草稿' } };
  const error = new ApiError(404, 'NOT_FOUND', '不可访问');
  const check = nextGraphCheck(initialCheck, error);
  const graph = { ...emptyGraph, nodes: [node] };
  const denied = await checkGraphAccess('7', Promise.reject(error));
  assert.deepEqual(graphView(check, denied, null, 'idle'), { mode: 'failure', error });
  assert.equal(canWriteGraph(check, check, { status: 'success', fetchStatus: 'idle', data: denied }), false);
  let kept = retainDraft(scope, draft, denied);
  assert.equal(kept, undefined);
  const allowedAgain = await checkGraphAccess('7', Promise.resolve(graph));
  kept = retainDraft(scope, kept, allowedAgain);
  assert.equal(kept, undefined);

  const otherCourse = await checkGraphAccess('8', Promise.resolve({ ...graph, courseId: '8' }));
  assert.equal(retainDraft(workspaceKey('u', 'TEACHER', '8'), draft, otherCourse), undefined);
  assert.equal(retainDraft(workspaceKey('v', 'TEACHER', '7'), draft, allowedAgain), undefined);
  assert.equal(retainDraft(workspaceKey('u', 'STUDENT', '7'), draft, allowedAgain), undefined);
  assert.equal(retainDraft(scope, draft, { mode: 'content', data: emptyGraph }), undefined);
  assert.equal(retainDraft(scope, draft, { mode: 'content', data: { ...graph, courseStatus: 'ARCHIVED' } }), undefined);

  const newerCheck = nextGraphCheck(check, error);
  assert.notEqual(readKey(check), readKey(newerCheck));
  assert.notEqual(readKey(check), readKey(check, 'new-visit'));
  assert.notEqual(readKey(check), readKey(check, 'visit', 'u', '8'));
  assert.notEqual(readKey(check), readKey(check, 'visit', 'v', '7'));
});

function graphNodes(ids) {
  return [...ids].map(id => ({ id, chapterId: '1', name: id, description: '', status: 'ACTIVE', version: 0 }));
}

function edge(id, sourceId, targetId, kind = 'PREREQUISITE') {
  return { id, sourceId, targetId, kind };
}

function verifyGeometry(diagram) {
  const segments = [];
  for (const { edge, points, label } of diagram.edges) {
    assert.ok(label.x > 0 && label.y > 0 && label.x + label.width < diagram.width && label.y + label.height < diagram.height);
    assert.equal(label.y + label.height / 2, points[1].y);
    assert.ok(label.x > Math.min(points[1].x, points[2].x));
    assert.ok(label.x + label.width < Math.max(points[1].x, points[2].x));
    for (let i = 1; i < points.length; i++) {
      const [start, end] = [points[i - 1], points[i]];
      assert.ok(start.x === end.x || start.y === end.y);
      const left = Math.min(start.x, end.x);
      const right = Math.max(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const bottom = Math.max(start.y, end.y);
      for (const node of diagram.nodes) {
        const intersects = left <= node.x + node.width && right >= node.x && top <= node.y + node.height && bottom >= node.y;
        assert.equal(intersects, false, 'a line segment must stay outside all node boxes');
      }
      for (const other of segments) {
        const sameHorizontal = top === bottom && other.top === top && other.bottom === top;
        const sameVertical = left === right && other.left === left && other.right === left;
        assert.ok(!sameHorizontal || left >= other.right || right <= other.left, 'horizontal lanes must not overlap');
        assert.ok(!sameVertical || top >= other.bottom || bottom <= other.top, 'vertical lanes must not overlap');
      }
      segments.push({ edgeId: edge.id, left, right, top, bottom });
    }
  }
  for (const { edge, label } of diagram.edges) {
    for (const { edgeId, left, right, top, bottom } of segments) {
      if (edge.id === edgeId) continue;
      // Allow one pixel on either side for the two-pixel relation stroke.
      const overlaps = label.x <= right + 1 && label.x + label.width >= left - 1
        && label.y <= bottom + 1 && label.y + label.height >= top - 1;
      assert.equal(overlaps, false, `${edge.id} label must clear the ${edgeId} line`);
    }
  }
}

test('a long edge remains visible below the middle node without covering shorter edges', () => {
  const diagram = layoutGraph(graphNodes('ABC'), [edge('ab', 'A', 'B'), edge('bc', 'B', 'C'), edge('ac', 'A', 'C')]);
  assert.equal(diagram.edges.length, 3);
  verifyGeometry(diagram);
  const long = diagram.edges.find(({ edge }) => edge.id === 'ac');
  const middle = diagram.nodes[1];
  assert.ok(long.points[1].y > middle.y + middle.height);
  assert.ok(long.points[1].x < middle.x && long.points[2].x > middle.x + middle.width);
  assert.equal(new Set(diagram.edges.map(route => route.label.y)).size, 3);
});

test('interleaved same-row relations leave each SVG label clear of the other line', () => {
  const ac = edge('ac', 'A', 'C');
  const bd = edge('bd', 'B', 'D', 'RELATED');
  for (const edges of [[ac, bd], [bd, ac]]) {
    const diagram = layoutGraph(graphNodes('ABCD'), edges);
    assert.deepEqual(diagram.edges.map(route => route.edge), edges);
    verifyGeometry(diagram);
  }
});

test('parallel relation types and reverse edges receive independent ports and routed lanes', () => {
  const diagram = layoutGraph(graphNodes('ABCDE'), [
    edge('ab', 'A', 'B'), edge('ab-related', 'A', 'B', 'RELATED'), edge('ba', 'B', 'A'),
    edge('ae', 'A', 'E'), edge('ae-related', 'A', 'E', 'RELATED'), edge('ea', 'E', 'A'),
  ]);
  assert.equal(diagram.edges.length, 6);
  verifyGeometry(diagram);
  const ports = diagram.edges.flatMap(({ edge, points }) => [
    { id: edge.sourceId, ...points[0] }, { id: edge.targetId, ...points.at(-1) },
  ]);
  assert.equal(new Set(ports.map(({ x, y }) => `${x},${y}`)).size, ports.length);
  for (const { id, x, y } of ports) {
    const box = diagram.nodes.find(({ node }) => node.id === id);
    assert.ok(x > box.x && x < box.x + box.width && y === box.y + box.height + 4);
  }
  for (const { edge, points } of diagram.edges) {
    assert.equal(points.at(-2).x, points.at(-1).x, edge.id);
    assert.ok(points.at(-2).y > points.at(-1).y, edge.id);
  }
});

test('pending graph delete blocks every competing write until its 404 or 403 is handled', async t => {
  const lock = new KnowledgeWriteLock();
  const transitions = [];
  const run = request => lock.run(signal => request(teacherWrite(signal)), busy => transitions.push(busy));
  const chapter = { id: '3', name: '原章节', sortOrder: 0, version: 1 };
  const node = { id: '11', chapterId: '3', name: '原名称', description: '', status: 'ACTIVE', version: 2 };
  const writes = [];
  let pendingDelete;
  let deleteDispatched;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    writes.push(request.method);
    assert.equal(request.method, 'DELETE');
    deleteDispatched.resolve();
    return pendingDelete.promise;
  });

  const competitors = [
    context => saveChapter('7', chapter, undefined, context),
    context => saveChapter('7', chapter, chapter, context),
    context => saveNode('7', node, undefined, context),
    context => saveNode('7', node, node, context),
    context => createEdge('7', { sourceId: '11', targetId: '12', kind: 'RELATED' }, context),
    context => removeEdge('7', '26', context),
  ];
  for (const status of [404, 403]) {
    deleteDispatched = Promise.withResolvers();
    pendingDelete = Promise.withResolvers();
    let check = initialCheck;
    const deleting = run(async context => {
      try {
        await removeEdge('7', '25', context);
      } catch (error) {
        check = nextGraphCheck(check, error);
        throw error;
      }
    });
    const rejected = assert.rejects(deleting, { status });
    await deleteDispatched.promise;
    for (const competitor of competitors) {
      await assert.rejects(run(competitor), /正在处理图谱写入/);
    }
    pendingDelete.resolve(Response.json({ code: 'TEST_DENIAL' }, { status }));
    await rejected;
    assert.equal(check.attempt, initialCheck.attempt + 1);
  }
  assert.deepEqual(writes, ['DELETE', 'DELETE']);
  assert.deepEqual(transitions, [true, false, true, false]);
});

test('a committed chapter with a late response keeps the graph write slot and reports success once', async t => {
  const lock = new KnowledgeWriteLock();
  const run = request => lock.run(signal => request(teacherWrite(signal)), () => {});
  const response = Promise.withResolvers();
  const committed = Promise.withResolvers();
  const chapter = { id: '77', name: '新增章节', sortOrder: 0, version: 0 };
  const writes = [];
  let firstSignal;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return Response.json({ data: teacherSession });
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    writes.push(request.method);
    if (request.method === 'POST') {
      firstSignal = request.signal;
      committed.resolve();
      return response.promise;
    }
    return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
  });

  const saving = run(context => saveChapter('7', chapter, undefined, context));
  await committed.promise;
  await assert.rejects(run(context => removeEdge('7', '25', context)), /正在处理图谱写入/);
  await assert.rejects(run(context => saveChapter('7', chapter, undefined, context)), /正在处理图谱写入/);
  assert.deepEqual(writes, ['POST']);
  assert.equal(firstSignal.aborted, false);
  response.resolve(Response.json({ data: chapter }));
  assert.deepEqual(await saving, chapter);
  await assert.rejects(run(context => removeEdge('7', '25', context)), { status: 404 });
  assert.equal(firstSignal.aborted, false);
  assert.deepEqual(writes, ['POST', 'DELETE']);
});

test('global auth reconnect 503 parks the graph route and restores the same draft only after a fresh graph check', async t => {
  const scope = workspaceKey(teacherSession.id, teacherSession.role, '7');
  const original = { id: '11', chapterId: '3', name: '原名称', description: '', status: 'ACTIVE', version: 3 };
  const draft = { ...openDraft(scope, { type: 'node', current: original }), fields: { name: '未保存输入' } };
  const latest = { ...original, version: 4 };
  const graph = { ...emptyGraph, nodes: [latest] };
  const write = teacherWrite();
  const retrySession = Promise.withResolvers();
  const confirmCourse = Promise.withResolvers();
  let globalReads = 0;
  let graphReads = 0;
  let edits = 0;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) {
      if (request.signal) return Response.json({ data: teacherSession });
      if (globalReads++ === 0) return Response.json({ code: 'DATABASE_UNAVAILABLE' }, { status: 503 });
      return retrySession.promise;
    }
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    if (path.endsWith('/knowledge-graph')) {
      graphReads++;
      return confirmCourse.promise;
    }
    assert.equal(request.method, 'PATCH');
    edits++;
    return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
  });

  let paused;
  await assert.rejects(saveNode('7', { ...original, ...draft.fields }, original, write), error => {
    paused = nextGraphCheck(initialCheck, error);
    return error.status === 404;
  });
  assert.deepEqual(graphView(paused, undefined, null, 'paused'), { mode: 'recheck', fetchStatus: 'paused' });

  let blocked;
  await assert.rejects(api('/me'), error => {
    assert.equal(error.status, 503);
    assert.equal(knowledgeAuthRecovery(true, teacherSession, error), true);
    assert.equal(knowledgeAuthRecovery(false, teacherSession, error), false);
    blocked = { status: 'error', data: teacherSession, error };
    return true;
  });
  assert.equal(confirmedKnowledgeSession(teacherSession, blocked), false);
  const reopened = restartGraphCheck(paused);
  const recovery = api('/me');
  assert.equal(knowledgeAuthRecovery(true, blocked.data, blocked.error), true);
  assert.equal(graphReads, 0);

  retrySession.resolve(Response.json({ data: teacherSession }));
  const restoredSession = await recovery;
  assert.equal(knowledgeAuthRecovery(true, restoredSession, null), false);
  assert.equal(confirmedKnowledgeSession(teacherSession, { status: 'success', data: restoredSession }), true);

  const cached = { status: 'success', fetchStatus: 'idle', data: { mode: 'content', data: graph } };
  assert.notDeepEqual(readKey(paused), readKey(reopened));
  assert.equal(canWriteGraph(paused, reopened, cached), false);
  const verification = readVerifiedGraph('7', restoredSession, write.signal);
  assert.equal(graphView(reopened, undefined, null, 'fetching').mode, 'recheck');
  confirmCourse.resolve(Response.json({ data: graph }));
  const verified = await verification;
  assert.equal(canWriteGraph(reopened, reopened, { status: 'success', fetchStatus: 'idle', data: verified }), true);
  assert.strictEqual(retainDraft(scope, draft, verified), draft);
  assert.deepEqual(editVersion(draft.confirmed, latest.version, null), { blocked: true, confirm: 4 });
  assert.equal(graphReads, 1);
  assert.equal(edits, 1);
});

test('global auth recovery never carries the previous graph draft into an unconfirmed or changed scope', async t => {
  const scope = workspaceKey(teacherSession.id, teacherSession.role, '7');
  const original = { id: '11', chapterId: '3', name: '原名称', description: '', status: 'ACTIVE', version: 3 };
  const draft = { ...openDraft(scope, { type: 'node', current: original }), fields: { name: '教师草稿' } };
  const denied = () => Response.json({ code: 'NOT_FOUND' }, { status: 404 });
  const graph = { ...emptyGraph, nodes: [original] };
  let session = teacherSession;
  let globalResponse = () => Response.json({ code: 'DATABASE_UNAVAILABLE' }, { status: 503 });
  let graphResponse = denied;
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/me')) return request.signal ? Response.json({ data: session }) : globalResponse();
    return graphResponse();
  });
  await assert.rejects(api('/me'), error => {
    assert.equal(knowledgeAuthRecovery(true, teacherSession, error), true);
    assert.equal(knowledgeAuthRecovery(true, null, error), false);
    assert.equal(knowledgeAuthRecovery(true, { ...teacherSession, mustChangePassword: true }, error), false);
    return true;
  });
  globalResponse = () => Response.json({ code: 'FORBIDDEN' }, { status: 403 });
  await assert.rejects(api('/me'), error => {
    assert.equal(knowledgeAuthRecovery(true, teacherSession, error), false);
    return true;
  });
  globalResponse = () => Response.json({ data: session });
  const signal = new AbortController().signal;

  for (session of [{ ...teacherSession, id: 'v' }, { ...teacherSession, role: 'STUDENT' }]) {
    const nextIdentity = await api('/me');
    assert.equal(confirmedKnowledgeSession(teacherSession, { status: 'success', data: nextIdentity }), false);
    const nextScope = workspaceKey(nextIdentity.id, nextIdentity.role, '7');
    graphResponse = () => Response.json({ data: graph });
    assert.equal(retainDraft(nextScope, draft, await readVerifiedGraph('7', nextIdentity, signal)), undefined);
  }

  session = teacherSession;
  assert.deepEqual(await api('/me'), teacherSession);
  for (const outcome of [denied, () => Response.json({ data: { ...graph, courseStatus: 'ARCHIVED' } }),
    () => Response.json({ data: emptyGraph })]) {
    graphResponse = outcome;
    assert.equal(retainDraft(scope, draft, await readVerifiedGraph('7', teacherSession, signal)), undefined);
  }
});
