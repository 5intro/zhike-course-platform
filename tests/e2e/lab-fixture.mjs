import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';

export function labOrigin(env) {
  assert.equal(env.S1_SMOKE_DISPOSABLE_DB, '1', '实验浏览器验收需要独立临时数据库');
  const url = new URL(env.E2E_BASE_URL ?? 'http://127.0.0.1:4173');
  assert(
    url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname) &&
      !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash,
    '实验浏览器验收仅支持本机回环 HTTP 源',
  );
  return url.origin;
}

export async function request(context, path, { method = 'GET', json, form, multipart, status = 200 } = {}) {
  const headers = {};
  if (method !== 'GET') {
    const csrf = await request(context, '/auth/csrf');
    headers[csrf.headerName] = csrf.token;
    headers['Idempotency-Key'] = randomUUID();
  }
  const response = await context.fetch('/api/v1' + path, {
    method, headers, data: json, form, multipart, timeout: 8_000, maxRedirects: 0,
  });
  assert.equal(response.status(), status, `${method} ${path}`);
  const payload = await response.json();
  return status < 400 ? payload.data : payload.code;
}

const login = (context, username, password) => request(context, '/auth/login', {
  method: 'POST', form: { username, password },
});

export async function createLabFixture(playwright, origin, env) {
  const adminPassword = env.S1_SMOKE_ADMIN_PASSWORD;
  assert(adminPassword, '缺少临时管理员密码 S1_SMOKE_ADMIN_PASSWORD');
  const adminUser = env.S1_SMOKE_ADMIN_USER ?? env.S1_SMOKE_ADMIN_NAME ?? 'admin';
  const suffix = randomBytes(5).toString('hex');
  const teacherLogin = 'lab_teacher_' + suffix;
  const teacherPassword = 'LabTeacher-' + randomUUID();
  const studentLogin = '00' + suffix;
  const studentPassword = 'LabStudent-' + randomUUID();
  const className = '实验验收班 ' + suffix;
  const admin = await playwright.request.newContext({ baseURL: origin });
  const teacher = await playwright.request.newContext({ baseURL: origin });
  const student = await playwright.request.newContext({ baseURL: origin });
  try {
    await login(admin, adminUser, adminPassword);
    const profile = await request(admin, '/me');
    assert.equal(profile.role, 'ADMIN');
    if (profile.mustChangePassword) {
      const temporary = 'LabAdmin-' + randomUUID();
      await request(admin, '/me/password', { method: 'POST', json: { oldPassword: adminPassword, newPassword: temporary } });
      await login(admin, adminUser, temporary);
    }
    await request(teacher, '/teacher-registrations', {
      method: 'POST', json: { loginName: teacherLogin, password: teacherPassword, displayName: '实验验收教师' },
    });
    const users = await request(admin, '/admin/users?pageSize=100');
    const teacherAccount = users.items.find(user => user.loginName === teacherLogin);
    assert(teacherAccount, '管理员未发现验收教师');
    await request(admin, `/admin/users/${teacherAccount.id}/status`, {
      method: 'PATCH', json: { status: 'ACTIVE' },
    });
    await login(teacher, teacherLogin, teacherPassword);
    const course = await request(teacher, '/courses', { method: 'POST', json: {
      code: 'LAB-' + suffix, term: '验收', title: '实验验收课程 ' + suffix, intro: '', syllabus: '', version: 0,
    } });
    const classroom = await request(teacher, '/classes', { method: 'POST', json: {
      name: className, grade: '验收', major: '计算机', foundedOn: '2026-09-01',
    } });
    await request(teacher, `/courses/${course.id}/classes`, { method: 'POST', json: { classId: classroom.id } });
    const preview = await request(teacher, '/student-imports/preview', {
      method: 'POST', multipart: { courseId: course.id, classId: classroom.id, file: {
        name: 'lab-roster.csv', mimeType: 'text/csv',
        buffer: Buffer.from(`\uFEFF学号,姓名\r\n${studentLogin},实验验收学生\r\n`),
      } },
    });
    assert(preview.canConfirm, '实验验收名单未通过预检');
    const imported = await request(teacher, `/student-imports/${preview.id}/confirm`, { method: 'POST' });
    const initialPassword = imported.initialCredentials?.[0]?.initialPassword;
    assert(initialPassword, '名单确认未生成验收学生账号');
    await login(student, studentLogin, initialPassword);
    await request(student, '/me/password', {
      method: 'POST', json: { oldPassword: initialPassword, newPassword: studentPassword },
    });
    await request(teacher, `/courses/${course.id}/open`, { method: 'POST' });
    return { teacherLogin, teacherPassword, studentLogin, studentPassword, courseId: course.id, className };
  } finally {
    await Promise.all([admin.dispose(), teacher.dispose(), student.dispose()]);
  }
}
