import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Outlet, createBrowserRouter, useLocation } from 'react-router-dom';
import { useAuth } from '../shared/auth/AuthProvider';
import { Failure, Loading } from '../shared/ui/Feedback';
import Shell from './Shell';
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
const Exams = lazy(() => import('../modules/exam/pages/ExamsPage'));
const Exam = lazy(() => import('../modules/exam/pages/ExamDetailPage'));
const ExamEditor = lazy(() => import('../modules/exam/pages/ExamEditorPage'));
const ExamAttempt = lazy(() => import('../modules/exam/pages/ExamAttemptPage'));
const ExamReview = lazy(() => import('../modules/exam/pages/ExamReviewPage'));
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
    { path: 'exams', element: wait(<Exams/>) }, { path: 'exams/:id', element: wait(<Exam/>) },
    { element: <Guard role="STUDENT"/>, children: [{ path: 'exams/:id/attempts/:attemptId', element: wait(<ExamAttempt/>) }] },
    { element: <Guard role="TEACHER"/>, children: [
      { path: questionCoursesPath, element: wait(<Courses key="question-courses" mode="questions"/>) },
      { path: courseQuestionRoute, element: wait(<QuestionBank/>) },
      { path: 'exams/new', element: wait(<ExamEditor/>) }, { path: 'exams/:id/edit', element: wait(<ExamEditor/>) },
      { path: 'exams/:id/review', element: wait(<ExamReview/>) },
      { path: 'classes', element: wait(<Classes/>) }, { path: 'classes/:id', element: wait(<Classroom/>) }, { path: 'student-imports', element: wait(<Import/>) },
    ] },
    { element: <Guard role="ADMIN"/>, children: [{ path: 'admin/users', element: wait(<Users/>) }] },
    { path: '*', element: <Navigate to="/" replace/> },
  ] }] },
]);
