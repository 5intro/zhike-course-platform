import type { User } from '../shared/auth/AuthProvider';
import { isCourseQuestionPath, questionCoursesPath } from '../modules/question/public.ts';

export type Role = User['role'];
export interface Section {
  path: string;
  title: string;
  roles: readonly Role[];
}

// Keep navigation and direct URL access on the same role policy.
// Object access (including membership in a course) stays on the server.
const sections: readonly Section[] = [
  { path: '/admin/users', title: '账号管理', roles: ['ADMIN'] },
  { path: '/courses', title: '我的课程', roles: ['TEACHER', 'STUDENT'] },
  { path: questionCoursesPath, title: '题库', roles: ['TEACHER'] },
  { path: '/experiments', title: '实验与评测', roles: ['TEACHER', 'STUDENT'] },
  { path: '/classes', title: '班级与学生', roles: ['TEACHER'] },
  { path: '/student-imports', title: '名单导入', roles: ['TEACHER'] },
  { path: '/account', title: '个人中心', roles: ['ADMIN', 'TEACHER', 'STUDENT'] },
];

export function visibleSections(role: Role, mustChangePassword = false) {
  return sections.filter(s => s.roles.includes(role) && (!mustChangePassword || s.path === '/account'));
}

export function sectionForPath(pathname: string) {
  const path = isCourseQuestionPath(pathname) ? questionCoursesPath : pathname.toLowerCase();
  return sections.find(s => path === s.path || path.startsWith(s.path + '/'));
}

export function homeFor(role: Role, mustChangePassword = false) {
  return mustChangePassword ? '/account' : role === 'ADMIN' ? '/admin/users' : '/courses';
}

export function redirectForAccess(
  pathname: string,
  user: Pick<User, 'role' | 'mustChangePassword'> | null | undefined,
  role?: Role,
) {
  if (!user) return '/login';
  if (user.mustChangePassword && pathname !== '/account') return '/account';
  const section = sectionForPath(pathname);
  if ((section && !section.roles.includes(user.role)) || (role && role !== user.role)) {
    return homeFor(user.role);
  }
}
