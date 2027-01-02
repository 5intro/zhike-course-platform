import assert from 'node:assert/strict';
import { SmokeSession, smokeOrigin } from '../../tools/s1-smoke.mjs';

export async function checkGraphPasswordGate(student, courseId) {
  const code = await student.request(`/courses/${courseId}/knowledge-graph`, { status: 403 });
  assert.equal(code, 'PASSWORD_CHANGE_REQUIRED', '初次登录未改密时应拒绝读取图谱');
}

async function read(page, origin, path) {
  const response = await page.request.get(`${origin}/api/v1${path}`);
  assert.equal(response.status(), 200, `GET ${path} 应成功`);
  return (await response.json()).data;
}

async function post(page, origin, path, data) {
  const csrf = await read(page, origin, '/auth/csrf');
  assert(csrf.headerName === 'X-CSRF-TOKEN' && typeof csrf.token === 'string', '需要当前测试会话的 CSRF 令牌');
  return page.request.post(`${origin}/api/v1${path}`, { headers: { [csrf.headerName]: csrf.token }, data });
}

export async function verifyKnowledgeGraph(teacher, student, fixture, webOrigin) {
  const apiOrigin = smokeOrigin(process.env);
  assert.equal(webOrigin, 'http://127.0.0.1:4173', '浏览器验收只使用 CI 回环站点');
  const { courseId } = fixture;
  const coursePath = `/courses/${courseId}`;
  const graphPath = `${coursePath}/knowledge-graph`;
  const graphHeading = page => page.getByRole('heading', { name: '课程知识图谱' });

  await teacher.goto(webOrigin + coursePath);
  await teacher.getByRole('link', { name: '知识图谱', exact: true }).click();
  await graphHeading(teacher).waitFor();
  const chapterName = '数据结构章节';
  await teacher.getByRole('button', { name: '新增章节', exact: true }).click();
  const editor = teacher.getByRole('dialog', { name: '新增章节' });
  await editor.getByLabel('章节名称').fill(chapterName);
  await editor.getByRole('button', { name: /^保\s*存$/ }).click();
  await editor.waitFor({ state: 'hidden' });
  await teacher.getByRole('button', { name: chapterName, exact: true }).waitFor();

  const initial = await read(teacher, webOrigin, graphPath);
  const teacherIdentity = await read(teacher, webOrigin, '/me');
  assert.deepEqual(initial.viewer, { id: teacherIdentity.id, role: 'TEACHER' });
  const chapter = initial.chapters.find(item => item.name === chapterName);
  assert(chapter, '刷新后的图谱应保留新章节');

  const sources = [];
  for (const name of ['顺序表', '链表']) {
    const response = await post(teacher, webOrigin, '/knowledge-nodes',
      { courseId, chapterId: chapter.id, name, description: 'CI 合成知识点', status: 'ACTIVE' });
    assert.equal(response.status(), 200, '教师应能在本课程章节创建知识点');
    sources.push((await response.json()).data);
  }
  const requests = [[sources[0], sources[1]], [sources[1], sources[0]]];
  const outcomes = await Promise.all(requests.map(([source, target]) => post(teacher, webOrigin, '/knowledge-edges',
    { courseId, sourceId: source.id, targetId: target.id, kind: 'PREREQUISITE' })));
  assert.deepEqual(outcomes.map(response => response.status()).sort(), [200, 409],
    '并发建立反向先修关系应只成功一条');
  const graph = await read(teacher, webOrigin, graphPath);
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0].kind, 'PREREQUISITE');

  await student.goto(webOrigin + graphPath);
  await graphHeading(student).waitFor();
  assert.equal(await student.getByRole('button', { name: '新增章节', exact: true }).count(), 0);
  const studentGraph = await read(student, webOrigin, graphPath);
  const studentIdentity = await read(student, webOrigin, '/me');
  assert.deepEqual(studentGraph.viewer, { id: studentIdentity.id, role: 'STUDENT' });
  assert.deepEqual(studentGraph.edges, graph.edges);
  const chapterInput = { courseId, name: '只读验证', sortOrder: 0 };
  assert.equal((await post(student, webOrigin, '/knowledge-chapters', chapterInput)).status(), 403);
  await student.goto(`${webOrigin}${coursePath}/questions`);
  await student.waitForURL(webOrigin + '/courses');

  const outsider = new SmokeSession(apiOrigin);
  await outsider.login(fixture.outsiderLogin, fixture.teacherPassword);
  await outsider.request(graphPath, { status: 404 });

  assert.equal((await post(teacher, webOrigin, `${coursePath}/archive`, {})).status(), 200);
  assert.equal((await post(teacher, webOrigin, '/knowledge-chapters', chapterInput)).status(), 409);
  const archived = await read(teacher, webOrigin, graphPath);
  assert.equal(archived.courseStatus, 'ARCHIVED');
  assert.deepEqual(archived.chapters, graph.chapters);
  assert.deepEqual(archived.edges, graph.edges);
  await teacher.reload();
  await graphHeading(teacher).waitFor();
  assert.equal(await teacher.getByRole('button', { name: '新增章节', exact: true }).count(), 0);
  console.log('通过：图谱真实写入、并发先修防环、会话与课程权限、改密门禁和归档只读');
}
