import { createElement as element, Fragment, lazy, Suspense, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, createBrowserRouter, matchPath, useLocation } from 'react-router-dom';
import { useAuth } from '../shared/auth/AuthProvider';
import { Failure, Loading } from '../shared/ui/Feedback';
import { knowledgeAuthRecovery, knowledgeRoutePattern } from '../modules/knowledge/public';
import Shell from './Shell';
import { courseQuestionRoute, questionCoursesPath } from '../modules/question/public';
import { homeFor, redirectForAccess, type Role } from './navigation';
import '../modules/question/pages/question-entry.css';

const Login = lazy(() => import('../modules/identity/pages/LoginPage'));
const Account = lazy(() => import('../modules/identity/pages/AccountPage'));
const Users = lazy(() => import('../modules/identity/pages/UsersPage'));
const Courses = lazy(() => import('../modules/course/pages/CoursesPage'));
const Course = lazy(() => import('../modules/course/pages/CoursePage'));
const Knowledge = lazy(() => import('../modules/knowledge/pages/KnowledgePage'));
const QuestionBank = lazy(() => import('../modules/question/pages/QuestionBankPage'));
const Classes = lazy(() => import('../modules/classroom/pages/ClassesPage'));
const Classroom = lazy(() => import('../modules/classroom/pages/ClassPage'));
const Import = lazy(() => import('../modules/classroom/pages/ImportPage'));
const Exams = lazy(() => import('../modules/exam/pages/ExamsPage'));
const Exam = lazy(() => import('../modules/exam/pages/ExamDetailPage'));
const ExamEditor = lazy(() => import('../modules/exam/pages/ExamEditorPage'));
const ExamAttempt = lazy(() => import('../modules/exam/pages/ExamAttemptPage'));
const ExamReview = lazy(() => import('../modules/exam/pages/ExamReviewPage'));
const wait = (node: ReactNode) => element(Suspense, { fallback: element(Loading) }, node);
function Guard({ role }: { role?: Role }) {
  const { user, loading, error } = useAuth();
  const { pathname } = useLocation();
  const knowledge = !role && !!matchPath(knowledgeRoutePattern, pathname);
  const recovering = knowledgeAuthRecovery(knowledge, user, error);
  if (loading) return element(Loading);
  if (error && !recovering) return knowledge
    ? element(KnowledgeSessionRetry, { error })
    : element(Failure, { error, retry: () => window.location.reload() });
  const redirect = redirectForAccess(pathname, user, role);
  if (redirect) return element(Navigate, { to: redirect, replace: true });
  // Keep only the graph workspace mounted through a recoverable global auth error.
  if (knowledge) return element(Fragment, null,
    element('div', { hidden: recovering }, element(Outlet)),
    recovering && element(KnowledgeSessionRetry, { error }));
  return element(Outlet);
}
function KnowledgeSessionRetry({ error }: { error: unknown }) {
  const cache = useQueryClient();
  return element(Failure, { error, retry: () => {
    void cache.refetchQueries({ queryKey: ['me'], exact: true }, { cancelRefetch: false });
  } });
}
function Home() {
  const { user } = useAuth();
  return element(Navigate, { to: user ? homeFor(user.role, user.mustChangePassword) : '/login', replace: true });
}
export const router = createBrowserRouter([
  { path: '/login', element: wait(element(Login)) },
  { element: element(Guard), children: [{ element: element(Shell), children: [
    { index: true, element: element(Home) }, { path: 'account', element: wait(element(Account)) },
    { path: 'courses', element: wait(element(Courses)) }, { path: 'courses/:id', element: wait(element(Course)) },
    { path: knowledgeRoutePattern, element: wait(element(Knowledge)) },
    { path: 'exams', element: wait(element(Exams)) }, { path: 'exams/:id', element: wait(element(Exam)) },
    { element: element(Guard, { role: 'STUDENT' }), children: [
      { path: 'exams/:id/attempts/:attemptId', element: wait(element(ExamAttempt)) },
    ] },
    { element: element(Guard, { role: 'TEACHER' }), children: [
      { path: questionCoursesPath, element: wait(element(Courses, { key: 'question-courses', mode: 'questions' })) },
      { path: courseQuestionRoute, element: wait(element(QuestionBank)) },
      { path: 'exams/new', element: wait(element(ExamEditor)) }, { path: 'exams/:id/edit', element: wait(element(ExamEditor)) },
      { path: 'exams/:id/review', element: wait(element(ExamReview)) },
      { path: 'classes', element: wait(element(Classes)) }, { path: 'classes/:id', element: wait(element(Classroom)) }, { path: 'student-imports', element: wait(element(Import)) },
    ] },
    { element: element(Guard, { role: 'ADMIN' }), children: [{ path: 'admin/users', element: wait(element(Users)) }] },
    { path: '*', element: element(Navigate, { to: '/', replace: true }) },
  ] }] },
]);
