import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { runSmoke } from '../../tools/s1-smoke.mjs';
import { checkActiveAttempt } from './exam-attempt.mjs';
import { manageQuestion } from './question-bank.mjs';

const preview = new URL(process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173');
assert(preview.protocol === 'http:' && preview.hostname === '127.0.0.1' &&
  preview.pathname === '/' && !preview.username && !preview.password && !preview.search && !preview.hash);

async function login(page, username, password) {
  await page.goto(preview.origin + '/login');
  await page.getByLabel('登录名 / 学号').fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '进入工作台' }).click();
  await page.getByRole('heading', { name: /^我的课程/ }).waitFor();
}

const beijingInput = (offsetMinutes) => new Date(Date.now() + (480 + offsetMinutes) * 60_000).toISOString().slice(0, 16);

async function draftAsTeacher(page, fixture) {
  await page.goto(preview.origin + '/exams/new?courseId=' + fixture.courseId);
  await page.getByRole('heading', { name: '创建考试' }).waitFor();
  await page.getByLabel('考试名称').fill('数据结构阶段测验');
  const classes = page.getByLabel('应考班级', { exact: true });
  await classes.focus();
  await classes.press('ArrowDown');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    .getByText(fixture.className, { exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByLabel('开始时间（北京时间）').fill(beijingInput(30));
  await page.getByLabel('结束时间（北京时间）').fill(beijingInput(150));
  await page.getByText('没有符合条件的试题', { exact: true }).waitFor();
  await page.getByRole('button', { name: '保存草稿' }).click();
  await page.getByRole('heading', { name: '数据结构阶段测验' }).waitFor();
  const id = new URL(page.url()).pathname.split('/').at(-1);
  assert.match(id, /^\d+$/);
  await page.getByRole('button', { name: '预览并发布' }).click();
  await page.getByText('试卷尚未选题', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '发布考试', exact: true }).count(), 0);
  return id;
}

async function publishFromBank(page, fixture, id) {
  const csrf = await page.request.get(preview.origin + '/api/v1/auth/csrf');
  assert.equal(csrf.status(), 200);
  const { data: proof } = await csrf.json();
  const headers = { [proof.headerName]: proof.token };
  const stem = '栈按后进先出的顺序取出元素。';
  const created = await page.request.post(preview.origin + '/api/v1/questions', {
    headers, data: {
      courseId: fixture.courseId, typeCode: 'TRUE_FALSE', difficulty: 'EASY', stem, answer: true,
    },
  });
  assert.equal(created.status(), 200);
  const { data: question } = await created.json();
  const enabled = await page.request.patch(`${preview.origin}/api/v1/questions/${question.id}/status`, {
    headers, data: { courseId: fixture.courseId, expectedVersion: 1, expectedStatus: 'DRAFT', status: 'AVAILABLE' },
  });
  assert.equal(enabled.status(), 200);
  await page.getByRole('button', { name: '编辑草稿' }).click();
  await page.waitForURL(`**/exams/${id}/edit`);
  await page.getByRole('heading', { name: '编辑考试' }).waitFor();
  await page.getByText(stem, { exact: true }).waitFor().catch(error => {
    throw new Error('返回考试编辑页后未显示刚启用的题目', { cause: error });
  });
  await page.getByRole('button', { name: '加入试卷' }).click();
  await page.getByLabel('第 1 题分值').fill('100');
  await page.getByRole('button', { name: '保存草稿' }).click();
  await page.getByRole('heading', { name: '数据结构阶段测验' }).waitFor();
  await page.getByRole('button', { name: '预览并发布' }).click();
  await page.getByText(stem, { exact: true }).waitFor().catch(error => {
    throw new Error('试卷预览未显示选入的题目', { cause: error });
  });
  await page.getByRole('button', { name: '发布考试', exact: true }).click();
  const published = page.waitForResponse(response => response.request().method() === 'POST' &&
    new URL(response.url()).pathname === `/api/v1/exams/${id}/publish`);
  await page.getByRole('button', { name: '确认发布', exact: true }).click();
  const receipt = await published;
  const publicationResult = await receipt.json();
  assert.equal(receipt.status(), 200, `发布请求失败 (${publicationResult.code ?? receipt.status()})`);
  assert.equal(publicationResult.data.exam.status, 'PUBLISHED');
  await page.getByRole('button', { name: '阅卷与统计' }).waitFor();
  const response = await page.request.get(`${preview.origin}/api/v1/exams/${id}`);
  assert.equal(response.status(), 200);
  const { data: result } = await response.json();
  assert.equal(result.exam.status, 'PUBLISHED');
}

async function checkStudent(page, fixture, id) {
  await login(page, fixture.studentNo, fixture.studentPassword);
  await page.goto(preview.origin + '/exams');
  await page.getByText('暂无考试', { exact: true }).waitFor();
  const response = await page.request.get(preview.origin + '/api/v1/exams/' + id);
  assert.equal(response.status(), 404);
  await page.goto(preview.origin + '/exams/new');
  await page.getByRole('heading', { name: /^我的课程/ }).waitFor();
}

async function main() {
  assert(process.argv[2], '传入 CI 中 Playwright 的位置');
  const fixture = await runSmoke(process.env);
  const { chromium } = await import(pathToFileURL(process.argv[2]));
  const browser = await chromium.launch();
  try {
    const teacher = await browser.newPage();
    const student = await browser.newPage({ viewport: { width: 390, height: 844 } });
    teacher.setDefaultTimeout(12_000);
    student.setDefaultTimeout(12_000);
    await manageQuestion(teacher, fixture);
    console.log('通过：同一教师会话完成题库启停与修订');
    await teacher.keyboard.press('Escape');
    await teacher.getByRole('dialog', { name: '历史版本', exact: true }).waitFor({ state: 'hidden' });
    await teacher.getByRole('navigation', { name: '教学空间' })
      .getByRole('link', { name: '考试', exact: true }).click();
    await teacher.waitForURL(preview.origin + '/exams');
    await teacher.getByRole('heading', { level: 1, name: /^考试(?:\s*\d+)?$/ }).waitFor();
    const id = await draftAsTeacher(teacher, fixture);
    await checkStudent(student, fixture, id);
    console.log('通过：考试草稿表单、空题库提示、草稿不可见和学生路由保护');
    await publishFromBank(teacher, fixture, id);
    console.log('通过：浏览器从真实题库选题、计分、预览并发布考试');
    await checkActiveAttempt(student, preview.origin);
    console.log('通过：浏览器答题模拟的持续输入、取消离开、保存失败和保存后离开');
  } finally {
    await browser.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : '考试浏览器验收出错');
  process.exitCode = 1;
}
