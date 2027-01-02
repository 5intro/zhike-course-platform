import assert from 'node:assert/strict';

// Network fixture for React behavior. Login, session and unrelated requests stay real.
async function interceptAttempt(page, examId) {
  const attemptId = '900001';
  const questionId = '900003';
  const path = '/api/v1/exam-attempts/' + attemptId;
  const writes = [];
  let saved;
  let failWrites = false;
  const respond = (route, data, status = 200) => route.fulfill({
    status, json: status === 200 ? { data } : { code: 'TEST_SAVE_FAILURE', message: '模拟保存失败' },
  });
  await page.route('**' + path, route => respond(route, {
    id: attemptId,
    examId,
    status: 'IN_PROGRESS',
    startedAt: '2030-01-01T08:00:00Z',
    deadlineAt: '2030-01-01T08:10:00Z',
    serverTime: '2030-01-01T08:01:00Z',
    submittedAt: null,
    submitReason: null,
    answers: saved ? [saved] : [],
    questions: [{ id: questionId, type: 'SHORT_ANSWER', stem: '请写下你的答案。', points: 100, options: [] }],
  }));
  await page.route('**' + path + '/answers/' + questionId, route => {
    assert.equal(route.request().method(), 'PUT');
    const data = route.request().postDataJSON();
    writes.push(data);
    if (failWrites) return respond(route, null, 503);
    assert.equal(data.version, saved?.version ?? 0);
    saved = { questionId, answer: data.answer, version: data.version + 1, savedAt: '2030-01-01T08:01:00Z' };
    return respond(route, saved);
  });
  return {
    attemptUrl: `/exams/${examId}/attempts/${attemptId}`,
    answerPath: path + '/answers/' + questionId,
    writes,
    fail(bool) { failWrites = bool; },
    saved: () => saved,
  };
}

async function checkContinuousTyping(page, editor, fixture) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  // Dispatch native input across seven 400 ms intervals. With trailing debounce
  // alone, the first request would still be pending at virtual t=2500 ms.
  const pendingWrite = page.waitForRequest(request =>
    request.method() === 'PUT' && new URL(request.url()).pathname === fixture.answerPath);
  for (let part = 1; part <= 7; part++) {
    await editor.evaluate((element, value) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    }, '连续输入'.repeat(part));
    // End at the hard deadline, before the quiet timer would fire.
    await page.clock.runFor(part < 7 ? 400 : 100);
  }
  const first = (await pendingWrite).postDataJSON();
  assert.equal(first.version, 0);
  assert.equal(first.answer.text, '连续输入'.repeat(7));
  await page.clock.resume();
  await page.getByText(/^已保存 ·/).waitFor();
}

export async function checkActiveAttempt(page, origin) {
  const examId = '900002';
  const fixture = await interceptAttempt(page, examId);
  await page.clock.install({ time: new Date('2030-01-01T08:01:00Z') });
  await page.goto(origin + fixture.attemptUrl);
  const editor = page.getByRole('textbox', { name: '简答题答案' });
  await editor.waitFor();
  await checkContinuousTyping(page, editor, fixture);

  fixture.fail(true);
  const answer = '离开前必须保存的答案';
  await editor.fill(answer);
  await page.getByText(/模拟保存失败/).waitFor();

  await page.getByRole('link', { name: '← 返回考试', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: '离开考试页面？' });
  await confirm.getByRole('button', { name: '继续答题' }).click();
  await confirm.waitFor({ state: 'hidden' });
  assert.equal(new URL(page.url()).pathname, fixture.attemptUrl);
  assert.equal(await editor.inputValue(), answer);

  await page.getByRole('navigation', { name: '教学空间' }).getByRole('link', { name: '我的课程' }).click();
  await confirm.getByRole('button', { name: '保存后离开' }).click();
  await confirm.getByText('未能保存全部修改，请继续答题并检查保存状态。').waitFor();
  assert.equal(new URL(page.url()).pathname, fixture.attemptUrl);

  fixture.fail(false);
  await confirm.getByRole('button', { name: '保存后离开' }).click();
  await page.waitForURL(origin + '/courses');
  assert.deepEqual(fixture.writes.at(-1), { answer: { text: answer }, version: 1 });
  assert.equal(fixture.saved()?.answer.text, answer);
  await page.getByRole('heading', { name: /^我的课程/ }).waitFor();
}
