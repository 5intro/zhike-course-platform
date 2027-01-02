import type { Course } from '../course/public';

export const questionCoursesPath = '/questions';
export const courseQuestionRoute = '/courses/:id/questions';

export function courseQuestionPath(courseId: string) {
  return courseQuestionRoute.replace(':id', encodeURIComponent(courseId));
}

export function isCourseQuestionPath(pathname: string) {
  return /^\/courses\/[^/]+\/questions\/*$/i.test(pathname);
}

export function questionCourseEntry(course: Pick<Course, 'id' | 'status'>) {
  return {
    to: courseQuestionPath(course.id),
    label: course.status === 'ARCHIVED' ? '查看只读题库' : '进入题库',
  };
}

export function questionCoursesEmptyState(search: string, total: number) {
  if (total > 0) return { description: '本页暂无课程，请选择其他页。' };
  if (search) return { description: '没有找到匹配的课程' };
  return {
    description: '暂时没有课程。请在「我的课程」选择「创建课程」，再进入该课程的题库。',
    createGuidePath: '/courses',
  };
}
