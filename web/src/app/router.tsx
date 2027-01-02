import { createElement as element, Fragment, lazy, Suspense, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Outlet, createBrowserRouter, matchPath, useLocation } from 'react-router-dom';
import { useAuth } from '../shared/auth/AuthProvider';
import { Failure, Loading } from '../shared/ui/Feedback';
import { knowledgeAuthRecovery, knowledgeRoutePattern } from '../modules/knowledge/public';
import Shell from './Shell';
import { homeFor, sectionForPath } from './navigation';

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
const wait = (node: ReactNode) => element(Suspense, { fallback: element(Loading) }, node);
function Guard({ role }: { role?: string }) {
  const { user, loading, error } = useAuth();
  const { pathname } = useLocation();
  const knowledge = !role && !!matchPath(knowledgeRoutePattern, pathname);
  const recovering = knowledgeAuthRecovery(knowledge, user, error);
  if (loading) return element(Loading);
  if (error && !recovering) return knowledge
    ? element(KnowledgeSessionRetry, { error })
    : element(Failure, { error, retry: () => window.location.reload() });
  if (!user) return element(Navigate, { to: '/login', replace: true });
  if (user.mustChangePassword && pathname !== '/account') return element(Navigate, { to: '/account', replace: true });
  const section = sectionForPath(pathname);
  if ((section && !section.roles.includes(user.role)) || (role && role !== user.role)) {
    return element(Navigate, { to: homeFor(user.role), replace: true });
  }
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
    { element: element(Guard, { role: 'TEACHER' }), children: [
      { path: 'courses/:id/questions', element: wait(element(QuestionBank)) },
      { path: 'classes', element: wait(element(Classes)) }, { path: 'classes/:id', element: wait(element(Classroom)) }, { path: 'student-imports', element: wait(element(Import)) },
    ] },
    { element: element(Guard, { role: 'ADMIN' }), children: [{ path: 'admin/users', element: wait(element(Users)) }] },
    { path: '*', element: element(Navigate, { to: '/', replace: true }) },
  ] }] },
]);
