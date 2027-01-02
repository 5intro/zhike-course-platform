import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export function smokeOrigin(env) {
  if (env.S1_SMOKE_DISPOSABLE_DB !== '1') {
    throw new Error('S1 冒烟需要独立的临时数据库。确认后设置 S1_SMOKE_DISPOSABLE_DB=1');
  }
  const url = new URL(env.S1_SMOKE_URL ?? 'http://127.0.0.1:18080');
  if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('S1_SMOKE_URL 必须是本机回环 HTTP 源地址');
  }
  return url.origin;
}

function requireResult(condition, message) {
  if (!condition) throw new Error(message);
}

export class SmokeSession {
  #sessionCookie;

  constructor(origin, send = fetch) {
    this.origin = origin;
    this.send = send;
  }

  async request(path, { method = 'GET', json, body, status = 200, headers, useCsrf = true } = {}) {
    const url = new URL('/api/v1' + path, this.origin);
    if (!url.pathname.startsWith('/api/v1/') || url.origin !== this.origin) {
      throw new Error('冒烟请求路径超出本机 API 范围');
    }
    const requestHeaders = new Headers(headers);
    if (method !== 'GET' && useCsrf) {
      const csrf = await this.request('/auth/csrf');
      requireResult(typeof csrf?.token === 'string' && typeof csrf?.headerName === 'string', 'CSRF 响应缺少令牌');
      requestHeaders.set(csrf.headerName, csrf.token);
    }
    if (this.#sessionCookie) requestHeaders.set('Cookie', this.#sessionCookie);
    if (json !== undefined) {
      requestHeaders.set('Content-Type', 'application/json');
      body = JSON.stringify(json);
    }
    const response = await this.send(url, {
      method,
      headers: requestHeaders,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    }).catch(() => { throw new Error(`${method} ${url.pathname} 请求失败或超时`); });
    for (const cookie of response.headers.getSetCookie()) {
      const value = cookie.match(/^JSESSIONID=([^;]*)/);
      if (value) this.#sessionCookie = value[1] && !/;\s*max-age=0(?:;|$)/i.test(cookie) ? value[0] : undefined;
    }
    const payload = await response.json().catch(() => null);
    requireResult(response.status === status,
      `${method} ${url.pathname} 应返回 ${status}，实际返回 ${response.status}`);
    requireResult(payload && typeof payload === 'object', `${method} ${url.pathname} 未返回 JSON`);
    return status < 400 ? payload.data : payload.code;
  }

  login(username, password, status = 200) {
    return this.request('/auth/login', { method: 'POST', body: new URLSearchParams({ username, password }), status });
  }
}

async function waitForServer(origin) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const ready = await new SmokeSession(origin).request('/health').catch(() => null);
    if (ready?.status === 'UP') return;
    await delay(1_000);
  }
  throw new Error('应用健康接口在等待期内未就绪');
}

async function activeTeacher(origin, admin, loginName, password, checkPending) {
  const teacher = new SmokeSession(origin);
  const registration = await teacher.request('/teacher-registrations', {
    method: 'POST', json: { loginName, displayName: 'S1 演示教师', password },
  });
  requireResult(registration.status === 'PENDING', '教师注册后应进入待审核状态');
  if (checkPending) await teacher.login(loginName, password, 401);
  const users = await admin.request('/admin/users?pageSize=100');
  const registered = users.items.find(user => user.loginName === loginName);
  requireResult(typeof registered?.id === 'string', '管理员未找到待审核的教师');
  await admin.request(`/admin/users/${registered.id}/status`, { method: 'PATCH', json: { status: 'ACTIVE' } });
  await teacher.login(loginName, password);
  const me = await teacher.request('/me');
  requireResult(me.role === 'TEACHER' && me.status === 'ACTIVE', '审核教师的会话权限不正确');
  return teacher;
}

export async function runSmoke(env, { checkBeforeStudentPasswordChange } = {}) {
  const origin = smokeOrigin(env);
  const adminPassword = env.S1_SMOKE_ADMIN_PASSWORD;
  requireResult(adminPassword, '缺少临时管理员密码 S1_SMOKE_ADMIN_PASSWORD');
  await waitForServer(origin);
  const suffix = randomBytes(6).toString('hex');
  const teacherPassword = 'Demo-' + randomUUID();
  const admin = new SmokeSession(origin);
  const adminUser = env.S1_SMOKE_ADMIN_USER ?? 'admin';
  await admin.login(adminUser, adminPassword);
  const adminProfile = await admin.request('/me');
  requireResult(adminProfile.role === 'ADMIN', '临时管理员会话权限不正确');
  if (adminProfile.mustChangePassword) {
    const changedPassword = 'Admin-' + randomUUID();
    await admin.request('/me/password', {
      method: 'POST', json: { oldPassword: adminPassword, newPassword: changedPassword },
    });
    await admin.login(adminUser, changedPassword);
  }
  const teacher = await activeTeacher(origin, admin, 'teacher_' + suffix, teacherPassword, true);
  const otherTeacher = await activeTeacher(origin, admin, 'outsider_' + suffix, teacherPassword, false);
  console.log('通过：教师注册、管理员审核与教师登录');

  const courseInput = { code: 'S1-' + suffix, term: 'S1', title: '冒烟课程', intro: '', syllabus: '', version: 0 };
  await teacher.request('/courses', { method: 'POST', json: courseInput, useCsrf: false, status: 403 });
  const course = await teacher.request('/courses', { method: 'POST', json: courseInput });
  const classroom = await teacher.request('/classes', {
    method: 'POST', json: { name: '冒烟班级', grade: 'S1', major: '测试', foundedOn: '2026-09-01' },
  });
  requireResult(typeof course.id === 'string' && typeof classroom.id === 'string', '课程及班级 ID 应为字符串');
  await teacher.request(`/courses/${course.id}/classes`, { method: 'POST', json: { classId: classroom.id } });
  await otherTeacher.request(`/courses/${course.id}`, { status: 404 });
  await otherTeacher.request(`/classes/${classroom.id}`, { status: 404 });
  console.log('通过：CSRF、建课建班、关联及越权隔离');

  const studentNo = '00' + suffix;
  const roster = new FormData();
  roster.set('courseId', course.id);
  roster.set('classId', classroom.id);
  roster.set('file', new Blob([`\uFEFF学号,姓名\r\n${studentNo},冒烟学生\r\n`], { type: 'text/csv' }), 'roster.csv');
  const preview = await teacher.request('/student-imports/preview', { method: 'POST', body: roster });
  const before = await teacher.request(`/classes/${classroom.id}/members`);
  requireResult(preview.canConfirm && before.total === 0, '名单预检应通过且不得写入正式成员');

  const confirm = () => teacher.request(`/student-imports/${preview.id}/confirm`, {
    method: 'POST', headers: { 'Idempotency-Key': 'smoke-' + suffix },
  });
  const imported = await confirm();
  const initial = imported.initialCredentials?.[0];
  requireResult(!imported.replayed && imported.createdAccounts === 1 && imported.initialCredentials?.length === 1
    && initial?.studentNo === studentNo && typeof initial.initialPassword === 'string', '首次确认未返回单个学生的凭据');
  const replay = await confirm();
  requireResult(replay.id === imported.id && replay.replayed && replay.initialCredentials?.length === 0, '重试不得重复发放初始密码');
  const members = await teacher.request(`/classes/${classroom.id}/members`);
  requireResult(members.total === 1 && members.items[0].studentNo === studentNo, '班级名单不符或学号前导零丢失');
  console.log('通过：名单预检、确认、幂等及学号前导零');

  const student = new SmokeSession(origin);
  const oldSession = new SmokeSession(origin);
  await student.login(studentNo, initial.initialPassword);
  await oldSession.login(studentNo, initial.initialPassword);
  requireResult((await student.request('/me')).mustChangePassword === true, '学生初次登录应要求改密');
  const blocked = await student.request(`/courses/${course.id}`, { status: 403 });
  requireResult(blocked === 'PASSWORD_CHANGE_REQUIRED', '学生未改密时应触发改密门禁');
  await checkBeforeStudentPasswordChange?.(student, course.id);
  const newPassword = 'Reset-' + randomUUID();
  await student.request('/me/password', {
    method: 'POST', json: { oldPassword: initial.initialPassword, newPassword },
  });
  requireResult(await oldSession.request('/me', { status: 401 }) === 'SESSION_EXPIRED', '改密后旧会话仍有效');
  await student.login(studentNo, newPassword);
  const profile = await student.request('/me');
  requireResult(profile.role === 'STUDENT' && profile.mustChangePassword === false, '学生改密后重新登录失败');
  await student.request(`/courses/${course.id}`, { status: 404 });
  await teacher.request(`/courses/${course.id}/open`, { method: 'POST' });
  const visible = await student.request(`/courses/${course.id}`);
  requireResult(visible.id === course.id && visible.status === 'OPEN', '学生无法进入已开放的已选课程');
  console.log('通过：学生初次改密、旧会话失效及课程可见性');
  return {
    courseId: course.id, className: classroom.name,
    teacherLogin: 'teacher_' + suffix, outsiderLogin: 'outsider_' + suffix,
    teacherPassword, studentNo, studentPassword: newPassword,
  };
}

if (import.meta.main) {
  try {
    await runSmoke(process.env);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
