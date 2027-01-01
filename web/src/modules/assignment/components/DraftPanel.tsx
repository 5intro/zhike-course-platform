import { Alert, App, Button, Card, Descriptions, List, Pagination, Popconfirm, Space } from 'antd';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, type PageResult } from '../../../shared/http/client';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import { assignmentPath, assignmentStatus, showTime, type Draft, type DraftInput, type Version } from '../model';
import { DraftForm } from './DraftForm';

const size = 10;

export function DraftPanel({ courseId, id }: { courseId: string; id: string }) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const { message } = App.useApp();
  const [page, setPage] = useState(1);
  const path = `${assignmentPath(courseId)}/${id}`;
  const key = ['assignment-draft', user?.id, courseId, id];
  const versionsKey = ['assignment-versions', user?.id, courseId, id];
  const query = useQuery({
    queryKey: key, refetchOnWindowFocus: false,
    queryFn: ({ signal }) => api<Draft>(`${path}/draft`, { signal }),
  });
  const versions = useQuery({
    queryKey: [...versionsKey, page],
    queryFn: ({ signal }) => api<PageResult<Version>>(`${path}/versions?page=${page}&pageSize=${size}`, { signal }),
    enabled: query.isSuccess,
  });
  const refresh = (draft: Draft, notice: string) => {
    cache.setQueryData(key, draft);
    setPage(1);
    void cache.invalidateQueries({ queryKey: versionsKey });
    void cache.invalidateQueries({ queryKey: ['assignments', user?.id, courseId] });
    message.success(notice);
  };
  const save = useMutation({
    mutationFn: (input: DraftInput) => api<Draft>(`${path}/draft`, { method: 'PUT', body: input }),
    onSuccess: draft => refresh(draft, '新题面版本已保存'),
  });
  const publish = useMutation({
    mutationFn: (expectedVersion: number) => api<Draft>(`${path}/publish`, { method: 'POST', body: { expectedVersion } }),
    onSuccess: draft => refresh(draft, '题面已发布'),
  });
  if (query.isPending) return <Loading/>;
  if (query.isError) return <Failure error={query.error} retry={() => query.refetch()}/>;
  const draft = query.data;
  const publishable = draft.canEdit && draft.publishedVersion !== draft.draft.versionNo;
  return <>
    <PageHeader title={draft.draft.title} status={<StatusTag {...assignmentStatus[draft.status]}/>}
      actions={publishable && <Popconfirm title={`发布题面第 ${draft.draft.versionNo} 版？`}
        onConfirm={() => publish.mutate(draft.draft.versionNo)}>
        <Button loading={publish.isPending} disabled={save.isPending}>发布题面</Button>
      </Popconfirm>}/>
    <Space direction="vertical" size="middle" style={{ display: 'flex' }}>
      <Descriptions size="small" items={[
        { key: 'version', label: '草稿题面', children: draft.draft.versionNo },
        { key: 'released', label: '已发布题面', children: draft.publishedVersion ?? '尚未发布' },
        { key: 'count', label: '已交 / 应交', children: `${draft.submittedCount} / ${draft.recipientCount}` },
      ]}/>
      {publish.isError && <Failure error={publish.error}/>}
      {publishable && <Alert type="info" message="发布需要开放课程，并接通有效名单和知识点校验。"/>}
      {draft.canEdit && <Card title="编辑题面">
        <DraftForm key={draft.draft.versionNo} courseId={courseId} current={draft}
          saving={save.isPending || publish.isPending} error={save.error} save={save.mutate}/>
      </Card>}
      <Card title="题面版本历史">
        {versions.isPending ? <Loading/> : versions.isError ? <Failure error={versions.error} retry={() => versions.refetch()}/> : <>
          <List dataSource={versions.data.items} renderItem={item => <List.Item>
            <details>
              <summary>第 {item.versionNo} 版 · {item.title} · {showTime(item.createdAt)}</summary>
              <p>{item.reason || '初始版本'}{item.publishedAt ? ` · 发布于 ${showTime(item.publishedAt)}` : ''}</p>
              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.requirements}</p>
            </details>
          </List.Item>}/>
          {versions.data.total > size && <Pagination current={page} total={versions.data.total} pageSize={size}
            showSizeChanger={false} onChange={setPage}/>}
        </>}
      </Card>
    </Space>
  </>;
}
