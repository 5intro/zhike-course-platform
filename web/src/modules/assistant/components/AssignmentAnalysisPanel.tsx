import { Alert, Button, Card, Space } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { ApiError } from '../../../shared/http/client';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { requestAnalysis } from '../model';

export function AssignmentAnalysisPanel({ courseId, assignmentId, versionNo }: {
  courseId: string;
  assignmentId: string;
  versionNo: number;
}) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const key = ['assignment-analysis', user?.id, courseId, assignmentId, versionNo];
  const analysis = useQuery({
    queryKey: key, retry: false,
    queryFn: ({ signal }) => requestAnalysis(courseId, assignmentId, versionNo, { signal }),
  });
  const generate = useMutation({
    mutationFn: () => requestAnalysis(courseId, assignmentId, versionNo, { method: 'POST' }),
    retry: false,
    onSuccess: data => cache.setQueryData(key, data),
    onError: error => {
      if (error instanceof ApiError && error.status === 409) void cache.invalidateQueries({ queryKey: key, exact: true });
    },
  });
  return <Card title={`题面第 ${versionNo} 版辅导`}>
    {analysis.isPending ? <Loading/> : analysis.isError ? <Failure error={analysis.error} retry={() => analysis.refetch()}/>
      : analysis.data.status === 'UNAVAILABLE' ? <Alert type="info" message="辅导暂未开放，仍可提交作业。"/>
      : analysis.data.status === 'READ_ONLY' ? <Alert type="info" message="课程已归档，无法生成新的辅导。"/>
      : analysis.data.status === 'READY' ? <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{analysis.data.answer}</p>
      : <Space direction="vertical">
        {generate.isError && <Failure error={generate.error}/>}
        <Button onClick={() => generate.mutate()} loading={generate.isPending}>{generate.isError ? '重试辅导' : '生成辅导提示'}</Button>
      </Space>}
  </Card>;
}
