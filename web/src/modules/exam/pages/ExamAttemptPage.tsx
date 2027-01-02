import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Popconfirm, Progress, Space } from 'antd';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { ApiError } from '../../../shared/http/client';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import { examApi } from '../api';
import { QuestionStem } from '../components/Paper';
import { displayDate, hasAnswer, type Attempt } from '../model';
import { AnswerInput } from '../components/AnswerInput';
import { UnsavedExamAnswers } from '../components/UnsavedExamAnswers';
import { useAttemptSession } from '../hooks/useAttemptSession';
import '../exam.css';

function clockText(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
}

function AttemptWorkspace({ initial, refresh }: { initial: Attempt; refresh: () => Promise<Attempt> }) {
  const [current, setCurrent] = useState(0);
  const { attempt, remaining, editable, busy, dirtyCount, completed, lastSaved, answerFor, edit,
    problem, conflict, save, flush, reset, submit, unsavedAtDeadline } = useAttemptSession({ initial, refresh });
  const question = attempt.questions[current];
  return <>
    <UnsavedExamAnswers count={dirtyCount} busy={busy || submit.isPending}
      canSave={editable && !conflict && !submit.isPending} flush={flush}/>
    <Link to={`/exams/${attempt.examId}`} className="back-link">← 返回考试</Link>
    <PageHeader title={attempt.status === 'SUBMITTED' ? '交卷记录' : '在线作答'} status={
      <StatusTag label={attempt.status === 'SUBMITTED' ? '已封存' : '作答中'} color="green"/>}/>
    <div className="exam-attempt-grid">
      <div className="exam-stack">
        {attempt.status === 'SUBMITTED' && <Alert type="success" showIcon message={attempt.submitReason === 'TIMEOUT' ? '考试到期，答案已封存' : '已交卷'}
          description={`交卷时间 ${displayDate(attempt.submittedAt)}。成绩发布后可从考试详情查看。`}/>}
        {unsavedAtDeadline > 0 && <Alert type="warning" showIcon
          message={`到期时有 ${unsavedAtDeadline} 道题的修改未保存，已按最后成功保存的答案封存。`}/>}
        {question && <Card title={`第 ${current + 1} 题 / 共 ${attempt.questions.length} 题`}>
          <QuestionStem question={question}/>
          <AnswerInput question={question} value={answerFor(question.id)} edit={value => edit(question.id, value)} disabled={!editable || submit.isPending}/>
          <div className="exam-controls exam-row"><Button disabled={current === 0} onClick={() => setCurrent(current - 1)}>上一题</Button>
            <Space wrap>{editable && <Button disabled={!hasAnswer(answerFor(question.id)) || submit.isPending} onClick={() => edit(question.id, null)}>清空作答</Button>}
              <Button disabled={current + 1 >= attempt.questions.length} onClick={() => setCurrent(current + 1)}>下一题</Button></Space>
          </div>
        </Card>}
        {problem !== undefined && <div className="exam-stack">
          <Failure error={problem} retry={!conflict && editable ? () => void save() : undefined}/>
          {conflict && <Popconfirm title="加载数据库中的答案？" description="当前页面未保存的修改会被清除。" onConfirm={() => void reset()}>
            <Button>加载服务器版本</Button></Popconfirm>}
        </div>}
        {submit.isError && <Failure error={submit.error} retry={remaining <= 0 ? () => submit.mutate(true) : undefined}/>}
      </div>
      <Card title="答题卡" className="exam-attempt-sidebar">
        {attempt.status === 'IN_PROGRESS' && <div className="exam-attempt-header">
          <span>剩余时间</span><span className="exam-countdown" data-urgent={remaining < 60_000}>{clockText(remaining)}</span>
        </div>}
        <Progress percent={attempt.questions.length ? Math.floor(completed * 100 / attempt.questions.length) : 0} showInfo={false}/>
        <p>{completed} / {attempt.questions.length} 题已作答</p>
        <div className="exam-answer-card">{attempt.questions.map((row, index) => <Button key={row.id}
          aria-label={`第 ${index + 1} 题，${hasAnswer(answerFor(row.id)) ? '已作答' : '未作答'}`} aria-current={index === current ? 'true' : undefined}
          variant={index === current ? 'solid' : hasAnswer(answerFor(row.id)) ? 'filled' : 'outlined'}
          color="primary" onClick={() => setCurrent(index)}>{index + 1}</Button>)}</div>
        <div className="exam-status-line" role="status">{busy ? '正在保存答案' : dirtyCount ? `${dirtyCount} 道题尚未保存` :
          lastSaved ? `已保存 · ${displayDate(lastSaved)}` : '修改后自动保存'}</div>
        {editable && <Popconfirm title="确认提交试卷？" description={`还有 ${attempt.questions.length - completed} 道题未作答。交卷后无法修改。`}
          onConfirm={() => submit.mutate(false)}><Button type="primary" block loading={submit.isPending} disabled={busy || !!problem}>交卷</Button></Popconfirm>}
      </Card>
    </div>
  </>;
}

export default function ExamAttemptPage() {
  const { attemptId, id } = useParams();
  const { user } = useAuth();
  const data = useQuery({ queryKey: ['exam-attempt', user?.id, attemptId],
    queryFn: ({ signal }) => examApi.attempt(attemptId!, signal),
    gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false, refetchOnReconnect: false });
  if (data.isPending || (!data.isFetchedAfterMount && data.isFetching)) return <Loading/>;
  if (data.isError) return <Failure error={data.error} retry={() => void data.refetch()}/>;
  if (data.data.examId !== id) return <Failure error={new ApiError(404, 'EXAM_NOT_FOUND', '此答卷不属于当前考试')}/>;
  return <AttemptWorkspace key={data.data.id} initial={data.data} refresh={() => examApi.attempt(data.data.id)}/>;
}
