import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialsCsv, csvCell, validateRosterFile } from '../src/modules/classroom/model/credentials.mjs';

test('credential CSV preserves leading zero student numbers and Unicode', () => {
  const csv = credentialsCsv([{ studentNo: '001001', displayName: '张同学', initialPassword: 'Zk_example_password' }]);
  assert.ok(csv.startsWith('\uFEFF')); assert.ok(csv.includes('"001001","张同学","Zk_example_password"'));
});
test('CSV quotes and commas do not create extra columns', () => { assert.equal(csvCell('李,"同学"'), '"李,""同学"""'); });
test('CSV formula initiators are escaped as text', () => {
  for (const value of ['=1+1', '+SUM(A1)', '-1', '@SUM(A1)', '\t=1', '\r=1']) assert.ok(csvCell(value).startsWith('"\''));
});
test('roster file accepts both formats and exactly the size boundary', () => {
  assert.equal(validateRosterFile('名单.CSV', 5 * 1024 * 1024), null);
  assert.equal(validateRosterFile('名单.xlsx', 1), null);
});
test('roster refuses empty files, oversize files and disguised extensions', () => {
  assert.ok(validateRosterFile('x.csv', 0)); assert.ok(validateRosterFile('x.csv', 5 * 1024 * 1024 + 1));
  assert.ok(validateRosterFile('x.csv.exe', 1)); assert.ok(validateRosterFile('x.xls', 1));
});
