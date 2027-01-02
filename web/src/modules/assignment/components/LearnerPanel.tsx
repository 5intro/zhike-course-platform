import { App, Button, Card, Form, Input, List, Pagination, Space } from 'antd';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, type PageResult } from '../../../shared/http/client';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import { AssignmentAnalysisPanel } from '../../assistant/public';
import { submitAssignment } from '../requests';
import {
  assignmentPath, assignmentStatus, showTime, submissionAttempt, type LearnerAssignment, type Submission, type SubmitInput,
} from '../model';

const size = 10;

export function LearnerPanel({ courseId, id }: { courseId: string; id: string }) {
  const { user } = useAuth();
  const { message } = App.useApp();
  const cache = useQueryClient();
  const [page, setPage] = useState(1);
  const [form] = Form.useForm<{ body: string }>();
  const attempt = useRef<SubmitInput | undefined>(undefined);
  const path = `${assignmentPath(courseId)}/${id}`;
  const historyKey = ['assignment-submissions', user?.id, courseId, id];
  const query = useQuery({
    queryKey: ['assignment-learner', user?.id, courseId, id],
    queryFn: ({ signal }) => api<LearnerAssignment>(path, { signal }),
  });
  const history = useQuery({
    queryKey: [...historyKey, page],
    queryFn: ({ signal }) => api<PageResult<Submission>>(`${path}/submissions?page=${page}&pageSize=${size}`, { signal }),
    enabled: query.isSuccess,
  });
  const save = useMutation({
    mutationFn: (input: SubmitInput) => submitAssignment(courseId, id, input),
    onSuccess: result => {
      attempt.current = undefined;
      form.resetFields();
      setPage(1);
      void cache.invalidateQueries({ queryKey: historyKey });
      message.success(`第 ${result.submissionNo} 次提交已保存`);
    },
  });
  if (query.isPending) return <Loading/>;
  if (query.isError) return <Failure error={query.error} retry={() => query.refetch()}/>;
  const assignment = query.data;
  return <>
    <PageHeader title={assignment.title} status={<StatusTag {...assignmentStatus[assignment.status]}/>}
      description={`题面第 ${assignment.versionNo} 版 · 截止 ${showTime(assignment.dueAt)}`}/>
    <Space direction="vertical" size="middle" style={{ display: 'flex' }}>
      <Card title="作业要求"><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{assignment.requirements}</p></Card>
      {save.isError && <Failure error={save.error}/>}
      {(assignment.canSubmit || save.isError) && <Card title="提交作业">
        <Form form={form} layout="vertical" disabled={save.isPending} onFinish={({ body }) => {
          const next = submissionAttempt(assignment.versionNo, body, attempt.current, () => crypto.randomUUID());
          attempt.current = next;
          save.mutate(next);
        }}>
          <Form.Item name="body" label="作业正文" rules={[{ required: true, whitespace: true, max: 16000 }]}>
            <Input.TextArea rows={6} maxLength={16000} showCount/>
          </Form.Item>
          <Space wrap>
            <Button type="primary" htmlType="submit" loading={save.isPending} disabled={!assignment.canSubmit}>提交正文</Button>
            {save.isError && <Button onClick={() => { void query.refetch(); void history.refetch(); }}>刷新题面和提交记录</Button>}
          </Space>
        </Form>
      </Card>}
      <Card title="我的提交历史">
        {history.isPending ? <Loading/> : history.isError ? <Failure error={history.error} retry={() => history.refetch()}/> : <>
          <List dataSource={history.data.items} locale={{ emptyText: <EmptyState description="还没有提交记录"/> }}
            renderItem={item => <List.Item><details>
              <summary>第 {item.submissionNo} 次提交 · 题面第 {item.assignmentVersionNo} 版 · {showTime(item.submittedAt)}</summary>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.body}</p>
            </details></List.Item>}/>
          {history.data.total > size && <Pagination current={page} total={history.data.total} pageSize={size}
            showSizeChanger={false} onChange={setPage}/>}
        </>}
      </Card>
      <AssignmentAnalysisPanel key={assignment.versionNo} courseId={courseId} assignmentId={id} versionNo={assignment.versionNo}/>
    </Space>
  </>;
}
