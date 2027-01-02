import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { DraftPanel } from '../components/DraftPanel';
import { LearnerPanel } from '../components/LearnerPanel';
import { assignmentPath } from '../model';

export default function AssignmentDetailPage() {
  const { courseId = '', assignmentId = '' } = useParams();
  const { user } = useAuth();
  const key = `${user?.id}/${courseId}/${assignmentId}`;
  return <>
    <Link to={assignmentPath(courseId)} className="back-link">← 返回课程作业</Link>
    {user?.role === 'TEACHER'
      ? <DraftPanel key={key} courseId={courseId} id={assignmentId}/>
      : <LearnerPanel key={key} courseId={courseId} id={assignmentId}/>}
  </>;
}
