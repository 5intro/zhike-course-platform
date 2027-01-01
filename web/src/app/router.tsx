import { lazy, Suspense, type ReactNode } from 'react';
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
const Classes = lazy(() => import('../modules/classroom/pages/ClassesPage'));
const Classroom = lazy(() => import('../modules/classroom/pages/ClassPage'));
const Import = lazy(() => import('../modules/classroom/pages/ImportPage'));
const wait = (node: ReactNode) => <Suspense fallback={<Loading/>}>{node}</Suspense>;
function Guard({ role }: { role?: string }) {
  const { user, loading, error } = useAuth();
  const { pathname } = useLocation();
  const knowledge = !role && !!matchPath(knowledgeRoutePattern, pathname);
  const recovering = knowledgeAuthRecovery(knowledge, user, error);
  if (loading) return <Loading/>;
  if (error && !recovering) return knowledge
    ? <KnowledgeSessionRetry error={error}/>
    : <Failure error={error} retry={() => window.location.reload()}/>;
  if (!user) return <Navigate to="/login" replace/>;
  if (user.mustChangePassword && pathname !== '/account') return <Navigate to="/account" replace/>;
  const section = sectionForPath(pathname);
  if ((section && !section.roles.includes(user.role)) || (role && role !== user.role)) {
    return <Navigate to={homeFor(user.role)} replace/>;
  }
  // Keep only the graph workspace mounted through a recoverable global auth error.
  if (knowledge) return <>
    <div hidden={recovering}><Outlet/></div>
    {recovering && <KnowledgeSessionRetry error={error}/>}
  </>;
  return <Outlet/>;
}
function KnowledgeSessionRetry({ error }: { error: unknown }) {
  const cache = useQueryClient();
  return <Failure error={error} retry={() => {
    void cache.refetchQueries({ queryKey: ['me'], exact: true }, { cancelRefetch: false });
  }}/>;
}
function Home() {
  const { user } = useAuth();
  return <Navigate to={user ? homeFor(user.role, user.mustChangePassword) : '/login'} replace/>;
}
export const router = createBrowserRouter([
  { path: '/login', element: wait(<Login/>) },
  { element: <Guard/>, children: [{ element: <Shell/>, children: [
    { index: true, element: <Home/> }, { path: 'account', element: wait(<Account/>) },
    { path: 'courses', element: wait(<Courses/>) }, { path: 'courses/:id', element: wait(<Course/>) },
    { path: knowledgeRoutePattern, element: wait(<Knowledge/>) },
    { element: <Guard role="TEACHER"/>, children: [
      { path: 'classes', element: wait(<Classes/>) }, { path: 'classes/:id', element: wait(<Classroom/>) }, { path: 'student-imports', element: wait(<Import/>) },
    ] },
    { element: <Guard role="ADMIN"/>, children: [{ path: 'admin/users', element: wait(<Users/>) }] },
    { path: '*', element: <Navigate to="/" replace/> },
  ] }] },
]);
