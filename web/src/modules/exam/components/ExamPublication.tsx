import { useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Popconfirm, Space } from 'antd';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { ApiError } from '../../../shared/http/client';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { examApi } from '../api';
import type { PublishExam, Summary } from '../model';
import { PaperPreview } from './Paper';

export default function ExamPublication({ exam }: { exam: Summary }) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const paperKey = ['exam-paper', user?.id, exam.id, exam.version];
  const detailKey = ['exam-detail', user?.id, exam.id];
  const draft = exam.status === 'DRAFT';
  const paper = useQuery({
    queryKey: paperKey,
    queryFn: ({ signal }) => examApi.preview(exam.id, signal),
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const receipt = useRef<{ content: string; key: string } | null>(null);
  const publish = useMutation({
    mutationFn: (input: PublishExam) => {
      const content = JSON.stringify(input);
      if (receipt.current?.content !== content) receipt.current = { content, key: crypto.randomUUID() };
      return examApi.publish(exam.id, input, receipt.current.key);
    },
    onSuccess: detail => {
      cache.setQueryData(detailKey, detail);
      void cache.invalidateQueries({ queryKey: ['exams', user?.id] });
    },
    onError: error => {
      if (error instanceof ApiError && error.status === 409) {
        void cache.invalidateQueries({ queryKey: paperKey, exact: true });
        void cache.invalidateQueries({ queryKey: detailKey, exact: true });
      }
    },
  });

  const change = publish.error instanceof ApiError && publish.error.code === 'EXAM_QUESTION_VERSION_CHANGED';
  return <div className="exam-stack">
    {change ? <Alert type="warning" showIcon message="试题版本已变化，考试尚未发布"
      description="请核对重新加载后的整张试卷，再确认发布。"/> :
      publish.isError && <Failure error={publish.error}/>}
    {paper.isFetching || paper.isPending || (!paper.isFetchedAfterMount && !paper.isError) ? <Loading/> :
      paper.isError ? <Failure error={paper.error} retry={() => void paper.refetch()}/> :
      paper.data.length === 0 ? <EmptyState description="试卷尚未选题"/> : <>
        {draft && <Space wrap>
          <Button onClick={() => void paper.refetch()} disabled={publish.isPending}>刷新预览</Button>
          <Popconfirm title="发布这场考试？" description="发布会冻结此处预览的试题版本和应考名单。"
            okText="确认发布" cancelText="取消"
            onConfirm={() => publish.mutateAsync({
              version: exam.version,
              questionVersions: paper.data.map(({ questionId, versionId }) => ({ questionId, versionId })),
            }).catch(() => undefined)}>
            <Button type="primary" loading={publish.isPending}>发布考试</Button>
          </Popconfirm>
        </Space>}
        <PaperPreview paper={paper.data}/>
      </>}
  </div>;
}
