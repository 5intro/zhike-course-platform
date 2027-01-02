import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader } from '../../../shared/ui/Page';
import { labApi, labKeys } from '../api';
import ExperimentForm from '../components/ExperimentForm';
import '../experiment.css';

export default function ExperimentEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const experiment = useQuery({
    queryKey: labKeys.detail(userId, id ?? ''),
    enabled: Boolean(id),
    queryFn: ({ signal }) => labApi.detail(id!, signal),
  });
  const back = id ? `/experiments/${id}` : '/experiments';
  return <>
    <Link className="back-link" to={back}>← {id ? '返回实验' : '返回实验列表'}</Link>
    <PageHeader title={id ? '编辑实验' : '创建实验'}
      description={experiment.data?.status === 'PUBLISHED' ? '保存为新草稿。已发布版本和已有提交保持可追溯。' : undefined}/>
    {id && experiment.isPending ? <Loading/> : experiment.isError ? <Failure error={experiment.error} retry={() => experiment.refetch()}/>
      : <ExperimentForm key={id ?? 'new'} userId={userId} experiment={experiment.data}
        initialCourseId={params.get('courseId') ?? undefined}/>}
  </>;
}
