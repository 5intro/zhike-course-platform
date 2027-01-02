import { App, Card } from 'antd';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api } from '../../../shared/http/client';
import { PageHeader } from '../../../shared/ui/Page';
import { DraftForm } from '../components/DraftForm';
import { assignmentPath, type Draft, type DraftInput } from '../model';

export default function NewAssignmentPage() {
  const { courseId = '' } = useParams();
  return <NewAssignment key={courseId} courseId={courseId}/>;
}

function NewAssignment({ courseId }: { courseId: string }) {
  const { user } = useAuth();
  const path = assignmentPath(courseId);
  const navigate = useNavigate();
  const cache = useQueryClient();
  const { message } = App.useApp();
  const save = useMutation({
    mutationFn: (input: DraftInput) => api<Draft>(path, { method: 'POST', body: input }),
    onSuccess: draft => {
      void cache.invalidateQueries({ queryKey: ['assignments', user?.id, courseId] });
      cache.setQueryData(['assignment-draft', user?.id, courseId, draft.id], draft);
      message.success('草稿已保存');
      navigate(`${path}/${draft.id}`, { replace: true });
    },
  });
  return <>
    <Link to={path} className="back-link">← 返回课程作业</Link>
    <PageHeader title="新建作业"/>
    <Card><DraftForm courseId={courseId} saving={save.isPending} error={save.error} save={save.mutate}/></Card>
  </>;
}
