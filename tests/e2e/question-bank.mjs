import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { runSmoke } from '../../tools/s1-smoke.mjs';
import { checkGraphPasswordGate, verifyKnowledgeGraph } from './knowledge-graph.mjs';

const preview = new URL(process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173');
assert(preview.origin === 'http://127.0.0.1:4173' && preview.pathname === '/' &&
  !preview.username && !preview.password && !preview.search && !preview.hash);

async function login(page, username, password) {
  await page.goto(preview.origin + '/login');
  await page.getByLabel('登录名 / 学号').fill(username);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '进入工作台' }).click();
  await page.getByRole('heading', { name: /^我的课程/ }).waitFor();
}

async function verifyRetryFocus(page, trigger, dialog, path, title) {
  // Fail only the first read. Hold the real retry until its loading UI is visible.
  const verified = Promise.withResolvers();
  let attempts = 0;
  const intercept = async route => {
    if (++attempts === 1) {
      await route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: '暂时不可用' } });
      return;
    }
    let failure;
    try {
      await dialog.locator('.page-loading').waitFor({ timeout: 4000 });
      assert.equal(await dialog.getByText(title, { exact: true }).evaluate(el =>
        el === document.activeElement), true, '加载期间焦点应留在抽屉标题');
    } catch (error) {
      failure = error;
    }
    try {
      await route.continue();
      verified.resolve(failure);
    } catch (error) {
      verified.resolve(failure ?? error);
    }
  };
  await page.route(path, intercept, { times: 2 });
  await trigger.click();
  const retry = dialog.getByRole('button', { name: /^重\s*试$/ });
  await retry.waitFor();
  await retry.focus();
  await Promise.all([page.waitForRequest(path), page.keyboard.press('Enter')]);
  const failure = await verified.promise;
  if (failure) throw failure;
  console.log('通过：键盘重试焦点保留在', title);
}

async function verifyQuestionHistory(page, currentQuestion, firstStem, secondStem) {
  const history = page.getByRole('dialog', { name: '历史版本', exact: true });
  await verifyRetryFocus(page, currentQuestion.getByRole('button', { name: '历史版本', exact: true }),
    history, /\/api\/v1\/questions\/\d+\/versions\?/, '历史版本');
  const firstVersion = history.getByRole('button', { name: '预览历史第 1 版', exact: true });
  await firstVersion.waitFor();
  assert.deepEqual(await history.locator('.question-history-row strong').allTextContents(), ['第 1 版']);
  const oldVersion = page.getByRole('dialog', { name: '第 1 版 · 历史只读预览', exact: true });
  await page.keyboard.press('Tab');
  assert.equal(await firstVersion.evaluate(el => el === document.activeElement), true);
  await verifyRetryFocus(page, firstVersion, oldVersion, /\/api\/v1\/questions\/\d+\/versions\/1\?/,
    '第 1 版 · 历史只读预览');
  await oldVersion.getByText(firstStem, { exact: true }).waitFor();
  await oldVersion.getByText('错误', { exact: true }).waitFor();
  assert.equal(await oldVersion.getByText(secondStem, { exact: true }).count(), 0);
  assert.equal(await oldVersion.getByText('正确', { exact: true }).count(), 0);
  assert.equal(await oldVersion.getByRole('textbox').count(), 0);
  assert.equal(await oldVersion.getByRole('radio').count(), 0);
  assert.equal(await oldVersion.getByRole('button', { name: /保存|编辑/ }).count(), 0);
  await oldVersion.getByRole('button', { name: '返回历史版本', exact: true }).click();
  await firstVersion.waitFor();
}

export async function manageQuestion(page, fixture) {
  await login(page, fixture.teacherLogin, fixture.teacherPassword);
  const bankPath = `/courses/${fixture.courseId}/questions`;
  const bankLink = page.locator(`a[href="${bankPath}"]`);
  await bankLink.click();
  await page.getByRole('heading', { name: '课程题库' }).waitFor();
  await page.getByRole('navigation', { name: '教学空间' })
    .getByRole('link', { name: '题库', exact: true }).click();
  await page.waitForURL(preview.origin + '/questions');
  await bankLink.click();
  await page.getByRole('heading', { name: '课程题库' }).waitFor();
  await page.goto(`${preview.origin}/courses/${fixture.courseId}`);
  await bankLink.click();
  await page.getByRole('heading', { name: '课程题库' }).waitFor();
  await page.getByRole('button', { name: '新建试题' }).click();
  const drawer = page.getByRole('dialog', { name: '新建试题' });
  const type = drawer.getByLabel('题型', { exact: true });
  await type.focus();
  await type.press('ArrowDown');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    .getByText('判断题', { exact: true }).click();
  const firstStem = '链表的节点必须连续存放。';
  const secondStem = '顺序表的元素必须连续存放。';
  await drawer.getByLabel('题干').fill(firstStem);
  await drawer.getByRole('radio', { name: '错误' }).check();
  await drawer.getByRole('button', { name: '保存试题' }).click();
  const question = stem => page.locator('.question-row').filter({ hasText: stem });
  await question(firstStem).getByText('草稿', { exact: true }).waitFor();
  await question(firstStem).getByRole('button', { name: /^启\s*用$/ }).click();
  await page.getByRole('button', { name: '确认启用' }).click();
  await question(firstStem).getByText('可用', { exact: true }).waitFor();

  await question(firstStem).getByRole('button', { name: /^编\s*辑$/ }).click();
  const edit = page.getByRole('dialog', { name: '编辑试题' });
  assert(await edit.getByRole('radio', { name: '错误' }).isChecked(), '判断题的 false 答案应恢复到表单');
  await edit.getByLabel('题干').fill(secondStem);
  await edit.getByRole('radio', { name: '正确' }).check();
  await edit.getByRole('button', { name: '保存新版本' }).click();
  await question(secondStem).getByText('第 2 版', { exact: true }).waitFor();
  await question(secondStem).getByRole('button', { name: /^停\s*用$/ }).click();
  await page.getByRole('button', { name: '确认停用' }).click();
  await question(secondStem).getByText('已停用', { exact: true }).waitFor();

  await page.reload();
  await question(secondStem).getByText('已停用', { exact: true }).waitFor();
  const response = await page.request.get(`${preview.origin}/api/v1/questions?courseId=${fixture.courseId}&status=DISABLED`);
  assert.equal(response.status(), 200);
  const { data } = await response.json();
  assert.equal(data.total, 1);
  assert.equal(data.items[0].version, 2);
  await verifyQuestionHistory(page, question(secondStem), firstStem, secondStem);
  return data.items[0].id;
}

async function verifyHistoryDenials(student, fixture, questionId) {
  const versions = `/questions/${questionId}/versions`;
  for (const path of [versions, `${versions}/1`]) {
    const endpoint = `${path}?courseId=${fixture.courseId}`;
    const response = await student.request.get(`${preview.origin}/api/v1${endpoint}`);
    assert.equal(response.status(), 404, '本课学生不可读取试题历史');
    const { code, data } = await response.json();
    assert.equal(code, 'NOT_FOUND');
    assert.equal(data, undefined);

    const outsiderDenial = await fixture.outsiderSession.request(endpoint, { status: 404 });
    assert.equal(outsiderDenial, 'NOT_FOUND', '非本课教师不可读取试题历史');
  }
}

async function main() {
  assert(process.argv[2], '传入 CI 中 Playwright 的位置');
  const fixture = await runSmoke(process.env, { checkBeforeStudentPasswordChange: checkGraphPasswordGate });
  const { chromium } = await import(pathToFileURL(process.argv[2]));
  const browser = await chromium.launch();
  try {
    const teacher = await browser.newPage();
    teacher.setDefaultTimeout(12_000);
    const questionId = await manageQuestion(teacher, fixture);
    const student = await browser.newPage({ viewport: { width: 390, height: 844 } });
    student.setDefaultTimeout(12_000);
    await login(student, fixture.studentNo, fixture.studentPassword);
    const response = await student.request.get(`${preview.origin}/api/v1/questions?courseId=${fixture.courseId}`);
    assert([403, 404].includes(response.status()), '学生不可读取题库和参考答案');
    console.log('通过：真实题库创建判断题、启用、修订、停用、刷新及学生权限隔离');
    await verifyHistoryDenials(student, fixture, questionId);
    console.log('通过：历史列表与只读旧答案，以及本课学生和非本课教师的历史接口权限');
    await verifyKnowledgeGraph(teacher, student, fixture, preview.origin);
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : '题库浏览器验收出错');
    process.exitCode = 1;
  }
}
