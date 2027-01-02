import assert from 'node:assert/strict';
import { test } from 'node:test';
import { submitAssignment } from '../src/modules/assignment/public.ts';
import { requestAnalysis } from '../src/modules/assistant/model.ts';
import { clearCsrf } from '../src/shared/http/client.ts';

test('a real client tutor request fails once and the independent submit request still succeeds with CSRF', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; clearCsrf(); });
  clearCsrf();
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.method ?? 'GET']);
    if (url.endsWith('/csrf')) return Response.json({ data: { token: 'synthetic', headerName: 'X-CSRF-TOKEN' } });
    assert.equal(options.headers.get('X-CSRF-TOKEN'), 'synthetic');
    assert.equal(options.credentials, 'same-origin');
    if (url.endsWith('/ai-analysis')) {
      assert.equal(options.body, undefined);
      return Response.json({ code: 'TUTOR_UNAVAILABLE', message: '辅导暂时不可用' }, { status: 503 });
    }
    const input = JSON.parse(options.body);
    assert.deepEqual(input, {
      assignmentVersionNo: 3, requestKey: 'cc700000-0000-4000-8000-000000000001', body: '合成文本',
    });
    return Response.json({ data: { submissionNo: 2, assignmentVersionNo: 3, body: input.body } });
  };
  await assert.rejects(requestAnalysis('8', '21', 3, { method: 'POST' }), error => {
    assert.equal(error.status, 503);
    assert.equal(error.code, 'TUTOR_UNAVAILABLE');
    return true;
  });
  const submitted = await submitAssignment('8', '21', {
    assignmentVersionNo: 3, requestKey: 'cc700000-0000-4000-8000-000000000001', body: '合成文本',
  });
  assert.equal(submitted.submissionNo, 2);
  assert.deepEqual(calls, [
    ['/api/v1/auth/csrf', 'GET'],
    ['/api/v1/courses/8/assignments/21/versions/3/ai-analysis', 'POST'],
    ['/api/v1/courses/8/assignments/21/submissions', 'POST'],
  ]);
});
