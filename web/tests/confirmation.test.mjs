import test from 'node:test';
import assert from 'node:assert/strict';
import { createConfirmation, confirmationNotice } from '../src/modules/classroom/model/confirmation.ts';

const first = { id: '13', total: 1, skipped: 0, createdAccounts: 1, replayed: false,
  initialCredentials: [{ studentNo: '001', displayName: '示例', initialPassword: 'synthetic' }] };

test('rapid confirms send once and a later click cannot replace the first response', async () => {
  const confirm = createConfirmation('13', 'test-key');
  let calls = 0;
  const send = async () => { calls++; return first; };
  const pending = confirm(send);
  assert.equal(await confirm(send), undefined);
  assert.deepEqual(await pending, first);
  assert.equal(await confirm(send), undefined);
  assert.equal(calls, 1);
});

test('retry after lost response keeps the same key and suppresses replayed credentials', async () => {
  const confirm = createConfirmation('13', 'test-key');
  const requests = [];
  await assert.rejects(confirm(async (...args) => { requests.push(args); throw new Error('timeout'); }), /timeout/);
  const result = await confirm(async (...args) => { requests.push(args); return { ...first, replayed: true }; });
  assert.deepEqual(requests, [['13', 'test-key'], ['13', 'test-key']]);
  assert.deepEqual(result.initialCredentials, []);
  assert.equal(result.createdAccounts, 1);
});

test('a mismatched batch is rejected and does not consume the correct batch', async () => {
  const confirm = createConfirmation('13', 'test-key');
  await assert.rejects(confirm(async () => ({ ...first, id: '14' })), /批次不一致/);
  assert.deepEqual(await confirm(async () => first), first);
});

test('deduplication counts imported students separately from created accounts', () => {
  assert.equal(confirmationNotice({ total: 5, skipped: 2, createdAccounts: 1 }), '已自动排除重复学生 2 人，导入 3 人');
  assert.equal(confirmationNotice({ total: 2, skipped: 2 }), '已自动排除重复学生 2 人，导入 0 人');
  assert.equal(confirmationNotice({ total: 1, skipped: 0 }), '学生名单已确认');
});
