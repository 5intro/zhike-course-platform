import { Alert, App, Button, Drawer, Form, Input } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { labApi, labKeys } from '../api';
import { pollSubmission, requestFor, type ActionRequest, type ExperimentDetail } from '../model';
import FrozenVersionReview from './FrozenVersionReview';
import SubmissionResult from './SubmissionResult';

export default function GradeReview({ userId, experiment, selectedId, onClose, onSelect }: {
  userId: string;
  experiment: ExperimentDetail;
  selectedId: string;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const [form] = Form.useForm<{ reason: string }>();
  const { message } = App.useApp();
  const cache = useQueryClient();
  const key = useRef<ActionRequest | undefined>(undefined);
  const id = experiment.id;
  const target = experiment.publishedVersionId;
  const query = useQuery({
    queryKey: labKeys.submission(userId, id, selectedId),
    queryFn: ({ signal }) => labApi.submission(selectedId, signal),
    refetchInterval: query => query.state.status === 'error' || query.state.data?.experimentId !== id
      ? false : pollSubmission(query.state.data),
  });
  const rejudge = useMutation({
    mutationFn: (reason: string) => {
      key.current = requestFor(key.current, { selectedId, target, reason });
      return labApi.rejudge(selectedId, target!, reason, key.current.key);
    },
    onSuccess: record => {
      cache.setQueryData(labKeys.submission(userId, id, record.id), record);
      void cache.invalidateQueries({ queryKey: labKeys.histories(userId, id) });
      void cache.invalidateQueries({ queryKey: labKeys.gradePages(userId, id) });
      message.success('重评已入队');
      onSelect(record.id);
    },
  });
  const submission = query.data?.experimentId === id ? query.data : undefined;
  return <Drawer title={submission ? `${submission.studentName}的评测记录` : '评测记录'}
    width="min(720px, 100%)" open onClose={onClose}>
    {query.isPending ? <Loading/> : query.isError ? <Failure error={query.error} retry={() => query.refetch()}/>
      : !submission ? <Alert type="warning" showIcon message="这条记录不属于当前实验。"/>
      : <>
        <SubmissionResult submission={submission}/>
        <FrozenVersionReview userId={userId} submission={submission}/>
        {submission.rejudgedFromId && <Button type="link" onClick={() => onSelect(submission.rejudgedFromId!)}>
          查看原提交及判分依据
        </Button>}
        {submission.kind === 'FORMAL' && submission.status === 'COMPLETED' && target && <>
          <h2 className="lab-section-title">重评</h2>
          <p className="lab-prose">使用已发布版本 {target} 新建评测记录，保留原结果与重评原因。</p>
          {!experiment.judgeAvailable && <Alert type="warning" showIcon message="评测服务尚未启用" className="lab-alert-gap"/>}
          <Form form={form} layout="vertical" onFinish={({ reason }) => {
            if (experiment.judgeAvailable && !rejudge.isPending) rejudge.mutate(reason.trim());
          }} disabled={rejudge.isPending || !experiment.judgeAvailable}>
            <Form.Item name="reason" label="重评原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
              <Input.TextArea rows={3} maxLength={500} showCount/>
            </Form.Item>
            {rejudge.isError && <div className="lab-alert-gap"><Failure error={rejudge.error}/></div>}
            <Button type="primary" htmlType="submit" loading={rejudge.isPending}>提交重评</Button>
          </Form>
        </>}
      </>}
  </Drawer>;
}
