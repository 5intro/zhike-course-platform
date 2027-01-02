import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Drawer, Form, Input, InputNumber, Popconfirm, Space, Statistic, Table } from 'antd';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import { examApi } from '../api';
import { ScoredAnswer } from '../components/Paper';
import { displayDate, examStatuses, type GradingSummary, type ScoredQuestion, type Summary } from '../model';
import '../exam.css';

function GradeEditor({ row, exam, attemptId, update }: {
  row: ScoredQuestion; exam: Summary; attemptId: string; update: () => void;
}) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const [form] = Form.useForm<{ score: number; reason: string }>();
  const save = useMutation({ mutationFn: ({ score, reason }: { score: number; reason: string }) =>
    examApi.grade(exam.id, attemptId, row.question.id, score, reason),
  onSuccess: result => {
    cache.setQueryData(['exam-grading', user?.id, exam.id, attemptId], result);
    form.setFieldValue('reason', '');
    update();
  } });
  return <Form form={form} layout="vertical" initialValues={{ score: row.score ?? undefined }} onFinish={value => save.mutate(value)}>
    <Form.Item name="score" label="本题得分" rules={[{ required: true, type: 'number', min: 0, max: row.question.points }]}>
      <InputNumber min={0} max={row.question.points} precision={2}/>
    </Form.Item>
    <Form.Item name="reason" label="评分说明" rules={[{ required: true, whitespace: true, message: '请填写评分说明' }]}>
      <Input.TextArea maxLength={500} rows={2}/>
    </Form.Item>
    {save.isError && <Failure error={save.error}/>}
    <Button htmlType="submit" loading={save.isPending}>{row.score === null ? '保存评分' : '修订评分'}</Button>
  </Form>;
}

function GradingPanel({ exam, attemptId, update }: { exam: Summary; attemptId: string; update: () => void }) {
  const { user } = useAuth();
  const query = useQuery({ queryKey: ['exam-grading', user?.id, exam.id, attemptId],
    queryFn: ({ signal }) => examApi.grading(exam.id, attemptId, signal) });
  if (query.isPending) return <Loading/>;
  if (query.isError) return <Failure error={query.error} retry={() => void query.refetch()}/>;
  return <div className="exam-stack">
    <Statistic title={query.data.attempt.studentName} value={query.data.attempt.totalScore ?? '待评分'}/>
    {query.data.questions.map((row, index) => <Card key={row.question.id} title={`第 ${index + 1} 题`}>
      <ScoredAnswer row={row}/>
      {row.question.type === 'SHORT_ANSWER' && exam.status === 'PUBLISHED' &&
        <GradeEditor row={row} exam={exam} attemptId={attemptId} update={update}/>}
    </Card>)}
  </div>;
}

function Review({ exam }: { exam: Summary }) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<GradingSummary>();
  const key = useRef<string | null>(null);
  const stats = useQuery({ queryKey: ['exam-statistics', user?.id, exam.id],
    queryFn: ({ signal }) => examApi.statistics(exam.id, signal),
    refetchInterval: exam.status === 'PUBLISHED' ? 10_000 : false });
  const attempts = useQuery({ queryKey: ['exam-grading-list', user?.id, exam.id, page],
    queryFn: ({ signal }) => examApi.attempts(exam.id, page, signal),
    refetchInterval: exam.status === 'PUBLISHED' ? 10_000 : false });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ['exam-statistics', user?.id, exam.id] });
    void cache.invalidateQueries({ queryKey: ['exam-grading-list', user?.id, exam.id] });
  };
  const publish = useMutation({ mutationFn: () => {
    key.current ??= crypto.randomUUID();
    return examApi.publishResults(exam.id, key.current);
  }, onSuccess: detail => { cache.setQueryData(['exam-detail', user?.id, exam.id], detail); refresh();
    void cache.invalidateQueries({ queryKey: ['exams', user?.id] }); } });
  const data = stats.data;
  const canPublish = !!data && data.pending === 0 && data.inProgress === 0 && Date.parse(exam.serverTime) >= Date.parse(exam.endsAt);
  return <>
    <Link className="back-link" to={`/exams/${exam.id}`}>← 返回考试</Link>
    <PageHeader title="阅卷与统计" description={exam.title} status={<StatusTag label={examStatuses[exam.status]} color="green"/>}
      actions={exam.status === 'PUBLISHED' && <Popconfirm title="发布所有考试成绩？" description="发布后学生能查看本人的考试结果。"
        onConfirm={() => publish.mutateAsync().catch(() => undefined)}>
        <Button type="primary" disabled={!canPublish} loading={publish.isPending}>发布成绩</Button>
      </Popconfirm>}/>
    <div className="exam-stack">
      {publish.isError && <Failure error={publish.error}/>}
      {exam.status === 'PUBLISHED' && !canPublish && <Alert type="info" showIcon message="考试结束且所有已交答卷评分完成后，可发布成绩。"/>}
      {stats.isPending ? <Loading/> : stats.isError ? <Failure error={stats.error} retry={() => void stats.refetch()}/> : data && <>
        <div className="exam-statistics">{[
          ['应考', data.expected], ['参加', data.participated], ['缺考', data.absent], ['答题中', data.inProgress],
          ['待阅', data.pending], ['已评', data.graded], ['均分', data.average ?? '不适用'], ['通过率', data.passRate == null ? '不适用' : `${data.passRate}%`],
        ].map(([label, value]) => <Card key={label}><Statistic title={label} value={value}/></Card>)}</div>
        <Card title="成绩分布"><Space wrap size="large">{data.distribution.map(row => <Statistic key={row.label} title={row.label} value={row.count} suffix="人"/>)}</Space></Card>
      </>}
      <Card title="答卷列表">
        {attempts.isPending ? <Loading/> : attempts.isError ? <Failure error={attempts.error} retry={() => void attempts.refetch()}/> :
          <Table<GradingSummary> rowKey="id" scroll={{ x: 620 }} dataSource={attempts.data.items}
            locale={{ emptyText: <EmptyState description="暂无学生答卷"/> }} pagination={{ current: page, pageSize: attempts.data.pageSize, total: attempts.data.total, onChange: setPage }}
            columns={[
              { title: '学生', dataIndex: 'studentName' }, { title: '学号', dataIndex: 'studentNo' },
              { title: '提交时间', render: (_, row) => displayDate(row.submittedAt) },
              { title: '状态', render: (_, row) => row.status === 'IN_PROGRESS' ? '作答中' : row.totalScore === null ? '待阅卷' : '已评分' },
              { title: '总分', render: (_, row) => row.totalScore ?? '—' },
              { title: '操作', render: (_, row) => <Button type="link" disabled={row.status !== 'SUBMITTED'} onClick={() => setSelected(row)}>查看答卷</Button> },
            ]}/>}
      </Card>
    </div>
    <Drawer open={!!selected} onClose={() => setSelected(undefined)} title="评分与答案" width="min(720px, 100vw)">
      {selected && <GradingPanel exam={exam} attemptId={selected.id} key={selected.id} update={refresh}/>}
    </Drawer>
  </>;
}

export default function ExamReviewPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const detail = useQuery({ queryKey: ['exam-detail', user?.id, id], queryFn: ({ signal }) => examApi.detail(id!, signal),
    refetchInterval: 10_000 });
  if (detail.isPending) return <Loading/>;
  if (detail.isError) return <Failure error={detail.error} retry={() => void detail.refetch()}/>;
  if (detail.data.exam.status === 'DRAFT') return <EmptyState description="考试发布后可查看阅卷与统计"/>;
  return <Review exam={detail.data.exam}/>;
}
