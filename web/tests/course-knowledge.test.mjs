import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionForPath } from '../src/app/navigation.ts';
import { ApiError, clearCsrf } from '../src/shared/http/client.ts';
import { editVersion, graphView } from '../src/modules/knowledge/editorPolicy.ts';
import { layoutGraph } from '../src/modules/knowledge/graphLayout.ts';
import { filterGraph } from '../src/modules/knowledge/model.ts';
import { knowledgePath } from '../src/modules/knowledge/public.ts';
import { knowledgeKey, readGraph, saveNode, removeEdge } from '../src/modules/knowledge/requests.ts';

test('course graph links and cache keys preserve course and user scope', () => {
  const path = knowledgePath('9007199254740993');
  assert.equal(path, '/courses/9007199254740993/knowledge-graph');
  assert.deepEqual(sectionForPath(path)?.roles, ['TEACHER', 'STUDENT']);
  assert.notDeepEqual(knowledgeKey('u', '7'), knowledgeKey('u', '8'));
  assert.notDeepEqual(knowledgeKey('u', '7'), knowledgeKey('v', '7'));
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
  }), error => error instanceof ApiError && error.status === 409);
  assert.equal(writes, 1);
});

test('deleting an immutable edge id includes the course scope', async t => {
  clearCsrf();
  t.after(clearCsrf);
  t.mock.method(globalThis, 'fetch', async (path, request) => {
    if (path.endsWith('/auth/csrf')) return Response.json({ data: { token: 'test-token', headerName: 'X-CSRF-TOKEN' } });
    assert.equal(path, '/api/v1/knowledge-edges/25?courseId=7');
    assert.equal(request.method, 'DELETE');
    return Response.json({ data: { deleted: true } });
  });
  assert.deepEqual(await removeEdge('7', '25'), { deleted: true });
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
  await assert.rejects(saveNode('7', draft, { id: '11', version: 3 }), error => {
    conflict = error;
    return error.status === 409;
  });
  const signal = new AbortController().signal;
  await assert.rejects(readGraph('7', signal), error => {
    assert.equal(error.status, 503);
    const view = graphView('7', original, error, true);
    assert.equal(view.mode, 'content');
    assert.strictEqual(view.data, original);
    return true;
  });
  assert.deepEqual(editVersion(3, 3, conflict), { blocked: true, confirm: undefined });
  assert.equal(writes.length, 1);

  const latest = await readGraph('7', signal);
  assert.equal(graphView('7', latest, null, true).mode, 'content');
  const candidate = editVersion(3, latest.nodes[0].version, conflict);
  assert.deepEqual(candidate, { blocked: true, confirm: 4 });
  assert.deepEqual(editVersion(candidate.confirm, 4, null), { blocked: false, confirm: undefined });
  assert.deepEqual(editVersion(candidate.confirm, 5, null), { blocked: true, confirm: 5 });
  assert.deepEqual(editVersion(3, undefined, conflict), { blocked: true, confirm: undefined });
  await saveNode('7', draft, { id: '11', version: candidate.confirm });
  assert.deepEqual(writes, [
    { ...draft, courseId: '7', version: 3 }, { ...draft, courseId: '7', version: 4 },
  ]);
});

test('graph editor is withheld until access is confirmed and hidden on denial or course mismatch', () => {
  const cached = { courseId: '7', courseStatus: 'OPEN', chapters: [], nodes: [], edges: [] };
  assert.deepEqual(graphView('7', cached, null, false), { mode: 'loading' });
  for (const status of [401, 403, 404]) {
    const error = new ApiError(status, 'DENIED', '不可访问');
    assert.deepEqual(graphView('7', cached, error, true), { mode: 'failure', error });
  }
  const wrongCourse = graphView('8', cached, null, true);
  assert.equal(wrongCourse.mode, 'failure');
  assert.equal(Object.hasOwn(wrongCourse, 'data'), false);
});

function graphNodes(ids) {
  return [...ids].map(id => ({ id, chapterId: '1', name: id, description: '', status: 'ACTIVE', version: 0 }));
}

function edge(id, sourceId, targetId, kind = 'PREREQUISITE') {
  return { id, sourceId, targetId, kind };
}

function verifyGeometry(diagram) {
  const segments = [];
  for (const { points, label } of diagram.edges) {
    assert.ok(label.x > 0 && label.x < diagram.width && label.y > 0 && label.y < diagram.height);
    assert.equal(label.y, points[1].y);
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
      segments.push({ left, right, top, bottom });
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
