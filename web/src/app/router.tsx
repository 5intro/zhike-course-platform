import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Outlet, createBrowserRouter, useLocation } from 'react-router-dom';
import { useAuth } from '../shared/auth/AuthProvider';
import { Failure, Loading } from '../shared/ui/Feedback';
import Shell from './Shell';
import { loadAssignmentDetail, loadAssignmentList, loadNewAssignment } from '../modules/assignment/public';
import { courseQuestionRoute, questionCoursesPath } from '../modules/question/public';
import { homeFor, redirectForAccess, type Role } from './navigation';
import '../modules/question/pages/question-entry.css';

const Login = lazy(() => import('../modules/identity/pages/LoginPage'));
const Account = lazy(() => import('../modules/identity/pages/AccountPage'));
const Users = lazy(() => import('../modules/identity/pages/UsersPage'));
const Courses = lazy(() => import('../modules/course/pages/CoursesPage'));
const Course = lazy(() => import('../modules/course/pages/CoursePage'));
const QuestionBank = lazy(() => import('../modules/question/pages/QuestionBankPage'));
const Classes = lazy(() => import('../modules/classroom/pages/ClassesPage'));
const Classroom = lazy(() => import('../modules/classroom/pages/ClassPage'));
const Import = lazy(() => import('../modules/classroom/pages/ImportPage'));
const AssignmentList = lazy(loadAssignmentList);
const AssignmentDetail = lazy(loadAssignmentDetail);
const NewAssignment = lazy(loadNewAssignment);
const wait = (node: ReactNode) => <Suspense fallback={<Loading/>}>{node}</Suspense>;
function Guard({ role }: { role?: Role }) {
  const { user, loading, error } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <Loading/>;
  if (error) return <Failure error={error} retry={() => window.location.reload()}/>;
  const redirect = redirectForAccess(pathname, user, role);
  return redirect ? <Navigate to={redirect} replace/> : <Outlet/>;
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
    { path: 'courses/:courseId/assignments', element: wait(<AssignmentList/>) },
    { path: 'courses/:courseId/assignments/:assignmentId', element: wait(<AssignmentDetail/>) },
    { element: <Guard role="TEACHER"/>, children: [
      { path: 'courses/:courseId/assignments/new', element: wait(<NewAssignment/>) },
      { path: questionCoursesPath, element: wait(<Courses key="question-courses" mode="questions"/>) },
      { path: courseQuestionRoute, element: wait(<QuestionBank/>) },
      { path: 'classes', element: wait(<Classes/>) }, { path: 'classes/:id', element: wait(<Classroom/>) }, { path: 'student-imports', element: wait(<Import/>) },
    ] },
    { element: <Guard role="ADMIN"/>, children: [{ path: 'admin/users', element: wait(<Users/>) }] },
    { path: '*', element: <Navigate to="/" replace/> },
  ] }] },
]);
