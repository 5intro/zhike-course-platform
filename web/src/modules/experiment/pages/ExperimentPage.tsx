import { EditOutlined, FormOutlined, TeamOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Descriptions, Popconfirm, Space } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { ApiError } from '../../../shared/http/client';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import ProblemStatement from '../components/ProblemStatement';
import StudentWorkspace from '../components/StudentWorkspace';
import { labApi, labKeys } from '../api';
import { experimentBadge, requestFor, showDate, type ActionRequest, type ExperimentDetail } from '../model';
import '../experiment.css';

function TeacherExperiment({ experiment, userId }: { experiment: ExperimentDetail; userId: string }) {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const cache = useQueryClient();
  const publishKey = useRef<ActionRequest | undefined>(undefined);
  const id = experiment.id;
  const publish = useMutation({
    mutationFn: () => {
      publishKey.current = requestFor(publishKey.current, experiment.version);
      return labApi.publish(id, experiment.version, publishKey.current.key);
    },
    onSuccess: async detail => {
      publishKey.current = undefined;
      cache.setQueryData(labKeys.detail(userId, id), detail);
      await Promise.all([
        cache.invalidateQueries({ queryKey: [...labKeys.all(userId), 'list'] }),
        cache.invalidateQueries({ queryKey: labKeys.gradePages(userId, id) }),
      ]);
      message.success('实验版本已发布');
    },
  });
  const hasHiddenCase = experiment.cases.some(item => item.visibility === 'HIDDEN');
  return <>
    <PageHeader title={experiment.title}
      status={<Space wrap><StatusTag {...experimentBadge(experiment)}/>
        {experiment.status === 'PUBLISHED' && experiment.hasDraft && <StatusTag label="有待发布草稿" color="gold"/>}</Space>}
      actions={<Space wrap>
        {experiment.status === 'PUBLISHED' && <Button icon={<TeamOutlined/>} onClick={() => navigate('grades')}>学生成绩</Button>}
        <Button icon={<EditOutlined/>} onClick={() => navigate('edit')}>编辑实验</Button>
        {experiment.hasDraft && <Popconfirm title="发布当前实验草稿？"
          description="题面、用例和当前参与名单会冻结为新的已发布版本。" okText="确认发布" cancelText="取消"
          onConfirm={() => { if (!publish.isPending) publish.mutate(); }}>
          <Button type="primary" icon={<FormOutlined/>} disabled={!hasHiddenCase} loading={publish.isPending}>发布实验</Button>
        </Popconfirm>}
      </Space>}/>
    {publish.isError && <div className="lab-alert-gap"><Failure error={publish.error}/></div>}
    {experiment.hasDraft && !hasHiddenCase && <Alert type="warning" showIcon className="lab-alert-gap"
      message="发布前至少配置一个隐藏用例。"/>}
    <div className="lab-workspace lab-workspace-teacher">
      <ProblemStatement experiment={experiment} teacher/>
      <Card title={experiment.hasDraft ? '草稿配置' : '发布配置'}>
        <Descriptions size="small" column={1} items={[
          { key: 'version', label: experiment.hasDraft ? '预览版本' : '当前版本', children: experiment.experimentVersionId },
          { key: 'published', label: '已发布版本', children: experiment.publishedVersionId ?? '未发布' },
          { key: 'opens', label: '开始时间', children: showDate(experiment.opensAt) },
          { key: 'closes', label: '截止时间', children: showDate(experiment.closesAt) },
          { key: 'classes', label: '参与班级', children: `${experiment.classIds.length} 个` },
          { key: 'knowledge', label: '知识点', children: `${experiment.knowledgePointIds.length} 个` },
          { key: 'time', label: '每用例时间上限', children: `${experiment.timeLimitMs} ms` },
          { key: 'mem', label: '内存上限', children: `${experiment.memoryLimitMiB} MiB` },
        ]}/>
      </Card>
    </div>
  </>;
}

export default function ExperimentPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const teacher = user?.role === 'TEACHER';
  const query = useQuery({
    queryKey: labKeys.detail(userId, id),
    queryFn: ({ signal }) => labApi.detail(id, signal),
  });
  const experiment = query.data;
  const accessLost = query.error instanceof ApiError && [401, 403, 404].includes(query.error.status);
  return <>
    <Link className="back-link" to="/experiments">← 返回实验列表</Link>
    {query.isPending ? <Loading/> : !experiment || accessLost ? <Failure error={query.error} retry={() => query.refetch()}/>
      : teacher ? <TeacherExperiment key={`${userId}:${id}`} experiment={experiment} userId={userId}/>
        : <>
          <PageHeader title={experiment.title}
            status={<StatusTag {...experimentBadge(experiment)}/>}
            description={`C17 · 每用例 ${experiment.timeLimitMs} ms · 内存 ${experiment.memoryLimitMiB} MiB`}
            actions={<Button loading={query.isFetching} onClick={() => query.refetch()}>刷新实验状态</Button>}/>
          {query.isRefetchError && <div className="lab-alert-gap"><Failure error={query.error} retry={() => query.refetch()}/></div>}
          <StudentWorkspace key={`${userId}:${id}`} userId={userId} experiment={experiment}/>
        </>}
  </>;
}
