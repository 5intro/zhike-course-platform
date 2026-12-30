import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError, clearCsrf } from '../src/shared/http/client.ts';

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;
globalThis.window = new EventTarget();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => clearCsrf());
after(() => { globalThis.fetch = originalFetch; globalThis.window = originalWindow; });

test('reads use same-origin credentials and unwrap the data envelope', async () => {
  globalThis.fetch = async (url, options) => { assert.equal(url, '/api/v1/courses'); assert.equal(options.credentials, 'same-origin'); return json({ data: { total: 2 } }); };
  assert.deepEqual(await api('/courses'), { total: 2 });
});
test('concurrent writes share one CSRF request and both carry its token', async () => {
  let tokens = 0, writes = 0;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/csrf')) { tokens++; return json({ data: { token: 'safe-token', headerName: 'X-CSRF-TOKEN' } }); }
    writes++; assert.equal(options.headers.get('X-CSRF-TOKEN'), 'safe-token'); assert.equal(options.body, '{"title":"课程"}'); return json({ data: {} });
  };
  await Promise.all([api('/courses', { method: 'POST', body: { title: '课程' } }), api('/courses', { method: 'POST', body: { title: '课程' } })]);
  assert.equal(tokens, 1); assert.equal(writes, 2);
});
test('multipart upload leaves the browser in control of its boundary', async () => {
  const form = new FormData(); form.set('courseId', '1');
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/csrf')) return json({ data: { token: 't', headerName: 'X-CSRF-TOKEN' } });
    assert.equal(options.body, form); assert.equal(options.headers.has('Content-Type'), false); return json({ data: {} });
  };
  await api('/student-imports/preview', { method: 'POST', body: form });
});
test('a failed mutation is not automatically replayed', async () => {
  let writes = 0;
  globalThis.fetch = async url => { if (url.endsWith('/csrf')) return json({ data: { token: 't', headerName: 'X-CSRF-TOKEN' } }); writes++; return json({ code: 'CONFLICT', message: '版本冲突', requestId: 'req-123' }, 409); };
  await assert.rejects(api('/courses/1', { method: 'PATCH', body: {} }), e => e instanceof ApiError && e.status === 409 && e.requestId === 'req-123');
  assert.equal(writes, 1);
});
test('expired authentication emits a session event', async () => {
  let expired = 0; const listener = () => expired++; window.addEventListener('auth:expired', listener);
  globalThis.fetch = async () => json({ code: 'SESSION_EXPIRED', message: '重新登录' }, 401);
  await assert.rejects(api('/me'), e => e.status === 401); assert.equal(expired, 1); window.removeEventListener('auth:expired', listener);
});
test('a cancelled old response cannot invalidate a newer user session', async () => {
  const controller = new AbortController(); let expired = 0; const listener = () => expired++; window.addEventListener('auth:expired', listener);
  globalThis.fetch = async () => { controller.abort(); return json({ message: '旧会话' }, 401); };
  await assert.rejects(api('/courses', { signal: controller.signal }), e => e.name === 'AbortError');
  assert.equal(expired, 0); window.removeEventListener('auth:expired', listener);
});
test('rotating a session forces a new CSRF token', async () => {
  let tokens = 0;
  globalThis.fetch = async url => url.endsWith('/csrf') ? json({ data: { token: `t-${++tokens}`, headerName: 'X-CSRF-TOKEN' } }) : json({ data: {} });
  await api('/test', { method: 'POST' }); clearCsrf(); await api('/test', { method: 'POST' }); assert.equal(tokens, 2);
});
test('an HTML success response is an explicit protocol error, not undefined data', async () => {
  globalThis.fetch = async () => new Response('<html>proxy error</html>', { status: 200 });
  await assert.rejects(api('/courses'), e => e instanceof ApiError && e.code === 'INVALID_RESPONSE');
});
test('an incomplete CSRF response blocks the write before it is sent', async () => {
  let calls = 0; globalThis.fetch = async url => { calls++; assert.ok(url.endsWith('/csrf')); return json({ data: {} }); };
  await assert.rejects(api('/courses', { method: 'POST', body: {} }), /安全会话响应不完整/); assert.equal(calls, 1);
});
