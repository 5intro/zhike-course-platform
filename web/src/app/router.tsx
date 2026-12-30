import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Outlet, createBrowserRouter } from 'react-router-dom';
import { useAuth } from '../shared/auth/AuthProvider';
import { Failure, Loading } from '../shared/ui/Feedback';
import Shell from './Shell';

const Login = lazy(() => import('../modules/identity/pages/LoginPage'));
const Account = lazy(() => import('../modules/identity/pages/AccountPage'));
const Users = lazy(() => import('../modules/identity/pages/UsersPage'));
const Courses = lazy(() => import('../modules/course/pages/CoursesPage'));
const Course = lazy(() => import('../modules/course/pages/CoursePage'));
const Classes = lazy(() => import('../modules/classroom/pages/ClassesPage'));
const Classroom = lazy(() => import('../modules/classroom/pages/ClassPage'));
const Import = lazy(() => import('../modules/classroom/pages/ImportPage'));
const wait = (node: ReactNode) => <Suspense fallback={<Loading/>}>{node}</Suspense>;
function Guard({ role }: { role?: string }) {
  const { user, loading, error } = useAuth();
  if (loading) return <Loading/>;
  if (error) return <Failure error={error} retry={() => window.location.reload()}/>;
  if (!user) return <Navigate to="/login" replace/>;
  if (user.mustChangePassword && window.location.pathname !== '/account') return <Navigate to="/account" replace/>;
  if (role && role !== user.role) return <Navigate to="/" replace/>;
  return <Outlet/>;
}
function Home() { const { user } = useAuth(); return <Navigate to={user?.role === 'ADMIN' ? '/admin/users' : '/courses'} replace/>; }
export const router = createBrowserRouter([
  { path: '/login', element: wait(<Login/>) },
  { element: <Guard/>, children: [{ element: <Shell/>, children: [
    { index: true, element: <Home/> }, { path: 'account', element: wait(<Account/>) },
    { path: 'courses', element: wait(<Courses/>) }, { path: 'courses/:id', element: wait(<Course/>) },
    { element: <Guard role="TEACHER"/>, children: [
      { path: 'classes', element: wait(<Classes/>) }, { path: 'classes/:id', element: wait(<Classroom/>) }, { path: 'student-imports', element: wait(<Import/>) },
    ] },
    { element: <Guard role="ADMIN"/>, children: [{ path: 'admin/users', element: wait(<Users/>) }] },
    { path: '*', element: <Navigate to="/" replace/> },
  ] }] },
]);
