import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createLabFixture, labOrigin, request } from './lab-fixture.mjs';

async function signIn(page, origin, login, password) {
  await page.goto(origin + '/login');
  await page.getByLabel('登录名 / 学号').fill(login);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '进入工作台' }).click();
  await page.getByRole('heading', { name: /^我的课程/ }).waitFor();
}

function localInput(offsetMinutes) {
  return new Date(Date.now() + (8 * 60 + offsetMinutes) * 60_000).toISOString().slice(0, 19);
}

async function selectOption(page, label, text, ordinal = 0) {
  const combobox = page.getByLabel(label, { exact: true }).nth(ordinal);
  await combobox.focus();
  await combobox.press('ArrowDown');
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    .getByText(text, { exact: true }).click();
  await page.keyboard.press('Escape');
}

async function editExperiment(teacher, origin, fixture) {
  await teacher.goto(`${origin}/experiments/new?courseId=${fixture.courseId}`);
  await teacher.getByRole('heading', { name: '创建实验' }).waitFor();
  await teacher.getByLabel('实验名称').fill('整数加法');
  await selectOption(teacher, '参与班级', fixture.className);
  await teacher.getByLabel('开放时间（北京时间）').fill(localInput(-5));
  await teacher.getByLabel('截止时间（北京时间）').fill(localInput(60));
  await teacher.getByLabel('实验题目', { exact: true }).fill('编写程序，计算两个整数之和。');
  await teacher.getByLabel('输入说明').fill('输入两个以空格分隔的整数。');
  await teacher.getByLabel('输出说明').fill('输出它们的和。');
  await teacher.getByRole('button', { name: '添加用例' }).click();
  await teacher.getByLabel('标准输入', { exact: true }).first().fill('1 2\n');
  await teacher.getByLabel('期望输出', { exact: true }).first().fill('3\n');
  await teacher.getByRole('button', { name: '添加用例' }).click();
  await selectOption(teacher, '可见范围', '隐藏用例', 1);
  await teacher.getByLabel('标准输入', { exact: true }).nth(1).fill('517 338\n');
  await teacher.getByLabel('期望输出', { exact: true }).nth(1).fill('855\n');
  await teacher.getByRole('button', { name: '保存草稿' }).click();
  await teacher.getByRole('heading', { name: '整数加法' }).waitFor();
  const experimentId = new URL(teacher.url()).pathname.split('/').at(-1);
  assert.match(experimentId, /^\d+$/);

  await teacher.getByRole('button', { name: '发布实验' }).click();
  await teacher.getByRole('button', { name: '确认发布' }).click();
  await teacher.getByRole('button', { name: '学生成绩' }).waitFor();
  await teacher.getByRole('button', { name: '学生成绩' }).click();
  await teacher.getByRole('heading', { name: '实验成绩' }).waitFor();
  await teacher.getByRole('cell', { name: '实验验收学生', exact: true }).waitFor();
  await teacher.getByRole('columnheader', { name: '成绩状态', exact: true }).waitFor();
  await teacher.getByRole('cell', { name: '未提交', exact: true }).waitFor();
  await teacher.goto(`${origin}/experiments/${experimentId}/edit`);
  await teacher.getByLabel('实验名称').fill('整数加法修订稿');
  await teacher.getByRole('button', { name: '保存草稿' }).click();
  await teacher.getByRole('heading', { name: '整数加法修订稿', exact: true }).waitFor();
  await teacher.getByText('有待发布草稿', { exact: true }).waitFor();
  return experimentId;
}

async function verifyStudent(student, context, origin, fixture, id) {
  const data = await request(context.request, `/experiments/${id}`);
  assert.equal(data.cases.length, 1);
  assert.equal(data.title, '整数加法', '编辑草稿改变了学生正在使用的发布版本');
  assert(data.cases.every(item => item.visibility === 'PUBLIC'));
  assert(!JSON.stringify(data).includes('517 338'), '学生接口返回了隐藏测试输入');
  assert.equal(data.judgeAvailable, false, '浏览器验收要求关闭真实评测');
  await student.goto(`${origin}/experiments?courseId=${fixture.courseId}`);
  await student.getByRole('link', { name: '整数加法' }).click();
  await student.getByRole('heading', { name: '整数加法', exact: true }).waitFor();
  const editor = student.getByRole('textbox', { name: 'C17 源码编辑器' });
  await editor.fill('int main(void) { return 0; }');
  assert.equal(await editor.inputValue(), 'int main(void) { return 0; }');
  assert(await student.getByRole('button', { name: '运行样例' }).isDisabled());
  assert(await student.getByRole('button', { name: '正式提交' }).isDisabled());
  await student.getByText('还没有评测记录', { exact: true }).waitFor();
  assert.equal(await student.getByText('517 338', { exact: true }).count(), 0);
  assert(await student.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    '窄屏实验工作区存在页面级横向溢出');
  const blocked = await context.request.get(`/api/v1/experiments/${id}/grades`);
  assert([403, 404].includes(blocked.status()), '学生能访问教师成绩入口');
}

async function main() {
  assert(process.argv[2], '传入 CI 环境中已安装的 Playwright 入口文件路径');
  const origin = labOrigin(process.env);
  const imported = await import(pathToFileURL(process.argv[2]));
  const playwright = imported.chromium ? imported : imported.default;
  const fixture = await createLabFixture(playwright, origin, process.env);
  const browser = await playwright.chromium.launch();
  try {
    const teacherContext = await browser.newContext({ baseURL: origin });
    const studentContext = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 } });
    const teacher = await teacherContext.newPage();
    const student = await studentContext.newPage();
    teacher.setDefaultTimeout(10_000);
    student.setDefaultTimeout(10_000);
    await signIn(teacher, origin, fixture.teacherLogin, fixture.teacherPassword);
    await teacher.getByRole('navigation', { name: '教学空间' })
      .getByRole('link', { name: '实验与评测', exact: true }).click();
    await teacher.waitForURL(origin + '/experiments');
    await teacher.getByRole('heading', { level: 1, name: /^实验与评测(?:\s*\d+)?$/ }).waitFor();
    const id = await editExperiment(teacher, origin, fixture);
    await signIn(student, origin, fixture.studentLogin, fixture.studentPassword);
    await verifyStudent(student, studentContext, origin, fixture, id);
    console.log('通过：教师编辑与发布、成绩名单、学生权限、隐藏用例保护、窄屏编辑和评测停用状态');
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : '实验浏览器验收出错');
    process.exitCode = 1;
  }
}
