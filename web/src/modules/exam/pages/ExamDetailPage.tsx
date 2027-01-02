import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Descriptions, Popconfirm, Space, Statistic, Tabs } from 'antd';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import { examApi } from '../api';
import { ScoredAnswer } from '../components/Paper';
import ExamPublication from '../components/ExamPublication';
import { displayDate, examStatuses, studentStates, type Summary } from '../model';
import '../exam.css';

function ResultView({ id }: { id: string }) {
  const { user } = useAuth();
  const result = useQuery({ queryKey: ['exam-result', user?.id, id], queryFn: ({ signal }) => examApi.result(id, signal) });
  if (result.isPending) return <Loading/>;
  if (result.isError) return <Failure error={result.error} retry={() => void result.refetch()}/>;
  if (result.data.attendance === 'ABSENT') return <EmptyState description="本次考试缺考"/>;
  return <div className="exam-stack"><Card><Statistic title="考试得分" value={result.data.totalScore ?? '—'} suffix="/ 100"/></Card>
    {result.data.questions.map((row, index) => <Card key={row.question.id} title={`第 ${index + 1} 题`}><ScoredAnswer row={row}/></Card>)}
  </div>;
}

function ExamOverview({ exam }: { exam: Summary }) {
  const { user } = useAuth();
  const teacher = user?.role === 'TEACHER';
  const navigate = useNavigate();
  const [tab, setTab] = useState('overview');
  const start = useMutation({ mutationFn: () => examApi.start(exam.id), onSuccess: attempt => {
    navigate(`/exams/${exam.id}/attempts/${attempt.id}`);
  } });
  const windowOpen = Date.parse(exam.serverTime) >= Date.parse(exam.opensAt) && Date.parse(exam.serverTime) < Date.parse(exam.endsAt);
  return <>
    <Link to="/exams" className="back-link">← 返回考试列表</Link>
    <PageHeader title={exam.title} status={<StatusTag label={teacher || !exam.studentState ? examStatuses[exam.status] : studentStates[exam.studentState]} color={exam.status === 'DRAFT' ? 'default' : 'green'}/>}
      actions={teacher ? <Space wrap>
        {exam.status === 'DRAFT' ? <><Link to={`/exams/${exam.id}/edit`}><Button>编辑草稿</Button></Link>
          <Button type="primary" onClick={() => setTab('paper')}>预览并发布</Button>
        </> : <Link to={`/exams/${exam.id}/review`}><Button type="primary">阅卷与统计</Button></Link>}
      </Space> : exam.status !== 'RESULTS_PUBLISHED' && (exam.attemptId ?
        <Link to={`/exams/${exam.id}/attempts/${exam.attemptId}`}><Button type="primary">{exam.studentState === 'IN_PROGRESS' ? '继续答题' : '查看交卷记录'}</Button></Link> :
        <Popconfirm title="开始考试？" description="从进入时开始计时，刷新页面不会重置剩余时间。" onConfirm={() => start.mutateAsync().catch(() => undefined)}>
          <Button type="primary" loading={start.isPending} disabled={!windowOpen}>开始考试</Button>
        </Popconfirm>)}/>
    {start.isError && <Failure error={start.error}/>}
    <Tabs activeKey={tab} onChange={setTab} items={[
      { key: 'overview', label: '考试信息', children: <Card><Descriptions column={{ xs: 1, md: 2 }} items={[
        { key: 'start', label: '开始（北京时间）', children: displayDate(exam.opensAt) },
        { key: 'end', label: '结束（北京时间）', children: displayDate(exam.endsAt) },
        { key: 'duration', label: '答题时长', children: `${exam.durationMinutes} 分钟` },
        { key: 'view', label: '成绩状态', children: exam.status === 'RESULTS_PUBLISHED' ? '已发布' : '未发布' },
      ]}/>
        {!teacher && exam.studentState === 'NOT_STARTED' && !windowOpen && <Alert showIcon type="info" message="考试尚未开放作答"/>}
      </Card> },
      ...(teacher ? [{ key: 'paper', label: '试卷预览', children: tab === 'paper' &&
        <ExamPublication key={exam.version} exam={exam}/> }] : []),
      ...(!teacher && exam.status === 'RESULTS_PUBLISHED' ? [{ key: 'result', label: '个人成绩', children: tab === 'result' && <ResultView id={exam.id}/> }] : []),
    ]}/>
  </>;
}

export default function ExamDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const detail = useQuery({ queryKey: ['exam-detail', user?.id, id], queryFn: ({ signal }) => examApi.detail(id!, signal),
    refetchInterval: user?.role === 'STUDENT' ? 10_000 : false });
  if (detail.isPending) return <Loading/>;
  if (detail.isError) return <Failure error={detail.error} retry={() => void detail.refetch()}/>;
  return <ExamOverview key={detail.data.exam.id} exam={detail.data.exam}/>;
}
