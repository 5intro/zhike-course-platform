import assert from 'node:assert/strict';
import test from 'node:test';
import { SmokeSession, smokeOrigin } from './s1-smoke.mjs';

test('only a declared disposable database and loopback origin are accepted', () => {
  assert.throws(() => smokeOrigin({}), /临时数据库/);
  for (const url of ['http://example.test', 'http://user@127.0.0.1:18080', 'http://127.0.0.1/x']) {
    assert.throws(() => smokeOrigin({ S1_SMOKE_DISPOSABLE_DB: '1', S1_SMOKE_URL: url }), /回环/);
  }
  assert.equal(smokeOrigin({ S1_SMOKE_DISPOSABLE_DB: '1' }), 'http://127.0.0.1:18080');
});

test('a write refreshes CSRF and preserves the session cookie', async () => {
  const requests = [];
  const session = new SmokeSession('http://127.0.0.1:18080', async (url, options) => {
    requests.push([url.pathname, options]);
    if (url.pathname.endsWith('/auth/csrf')) {
      return Response.json({ data: { token: 'test-csrf', headerName: 'X-CSRF-TOKEN' } }, {
        headers: { 'Set-Cookie': 'JSESSIONID=test-session; Path=/; HttpOnly' },
      });
    }
    return Response.json({ data: { authenticated: true } });
  });
  assert.equal((await session.login('teacher_test', 'fixture-password')).authenticated, true);
  assert.deepEqual(requests.map(([path]) => path), ['/api/v1/auth/csrf', '/api/v1/auth/login']);
  const options = requests[1][1];
  assert.equal(options.headers.get('X-CSRF-TOKEN'), 'test-csrf');
  assert.equal(options.headers.get('Cookie'), 'JSESSIONID=test-session');
  assert.equal(options.body.get('username'), 'teacher_test');
  assert.equal(options.redirect, 'manual');
});

test('failure output omits HTTP payloads and synthetic passwords', async () => {
  const session = new SmokeSession('http://127.0.0.1:18080', async () =>
    Response.json({ message: 'secret-from-a-response' }, { status: 500 }));
  await assert.rejects(session.request('/test', {
    method: 'POST', useCsrf: false, json: { password: 'secret-from-a-request' },
  }), error => {
    assert.match(error.message, /实际返回 500/);
    assert.doesNotMatch(error.message, /secret-from-a-/);
    return true;
  });
});
