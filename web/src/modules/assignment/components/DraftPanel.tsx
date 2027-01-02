import { Alert, App, Button, Card, Descriptions, List, Pagination, Popconfirm, Space } from 'antd';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, ApiError, errorText, type PageResult } from '../../../shared/http/client';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import {
  assignmentPath, assignmentStatus, requiresDraftReview, showTime, type Draft, type DraftInput, type Version,
} from '../model';
import { DraftForm } from './DraftForm';
import { DraftConflict } from './DraftConflict';

const size = 10;

export function DraftPanel({ courseId, id }: { courseId: string; id: string }) {
  const { user } = useAuth();
  const path = `${assignmentPath(courseId)}/${id}`;
  const key = ['assignment-draft', user?.id, courseId, id];
  const query = useQuery({
    queryKey: key,
    refetchOnMount: 'always', refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: ({ signal }) => api<Draft>(path + '/draft', { signal }),
  });
  if (query.isFetchedAfterMount && query.data) return <DraftEditor courseId={courseId} path={path} initial={query.data}/>;
  if (query.isError) return <Failure error={query.error} retry={() => query.refetch()}/>;
  return <Loading/>;
}

function DraftEditor({ courseId, path, initial }: { courseId: string; path: string; initial: Draft }) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const { message } = App.useApp();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState(initial);
  const [startedEditable] = useState(initial.canEdit);
  const [formVersion, setFormVersion] = useState(0);
  const key = ['assignment-draft', user?.id, courseId, initial.id];
  const versionsKey = ['assignment-versions', user?.id, courseId, initial.id];
  const versions = useQuery({
    queryKey: [...versionsKey, page],
    queryFn: ({ signal }) => api<PageResult<Version>>(`${path}/versions?page=${page}&pageSize=${size}`, { signal }),
  });
  const refresh = (draft: Draft) => {
    setDraft(draft);
    cache.setQueryData(key, draft);
    setPage(1);
    void cache.invalidateQueries({ queryKey: versionsKey });
    void cache.invalidateQueries({ queryKey: ['assignments', user?.id, courseId] });
  };
  const save = useMutation({
    mutationFn: (input: DraftInput) => api<Draft>(`${path}/draft`, { method: 'PUT', body: input }),
    onSuccess: draft => {
      refresh(draft);
      setFormVersion(value => value + 1);
      publish.reset();
      message.success('新题面版本已保存');
    },
  });
  const publish = useMutation({
    mutationFn: (expectedVersion: number) => api<Draft>(`${path}/publish`, { method: 'POST', body: { expectedVersion } }),
    onSuccess: draft => {
      refresh(draft);
      message.success('题面已发布');
    },
  });
  const latest = useMutation({ mutationFn: () => api<Draft>(path + '/draft') });
  const conflict = [save.error, publish.error].some(requiresDraftReview);
  const resolveConflict = (serverDraft: Draft, keepInput: boolean) => {
    refresh(serverDraft);
    if (!keepInput) setFormVersion(value => value + 1);
    latest.reset();
    save.reset();
    publish.reset();
  };
  const publishable = draft.canEdit && draft.publishedVersion !== draft.draft.versionNo;
  return <>
    <PageHeader title={draft.draft.title} status={<StatusTag {...assignmentStatus[draft.status]}/>}
      actions={publishable && <Popconfirm title={`发布题面第 ${draft.draft.versionNo} 版？`}
        onConfirm={() => { if (!conflict) publish.mutate(draft.draft.versionNo); }}>
        <Button loading={publish.isPending} disabled={save.isPending || conflict}>发布题面</Button>
      </Popconfirm>}/>
    <Space direction="vertical" size="middle" style={{ display: 'flex' }}>
      <Descriptions size="small" items={[
        { key: 'version', label: '草稿题面', children: draft.draft.versionNo },
        { key: 'released', label: '已发布题面', children: draft.publishedVersion ?? '尚未发布' },
        { key: 'count', label: '已交 / 应交', children: `${draft.submittedCount} / ${draft.recipientCount}` },
      ]}/>
      {publish.isError && (publish.error instanceof ApiError && publish.error.status === 409 && !requiresDraftReview(publish.error)
        ? <Alert type="error" showIcon message="无法发布题面" description={errorText(publish.error)}/>
        : <Failure error={publish.error}/>)}
      {publishable && <Alert type="info" message="发布需要开放课程，并接通有效名单和知识点校验。"/>}
      {conflict && <DraftConflict latest={latest.data} error={latest.error} loading={latest.isPending}
        reload={() => latest.mutate()} resolve={resolveConflict}/>}
      {startedEditable && <Card title="编辑题面">
        {!draft.canEdit && <Alert type="info" message="当前草稿只读，表单保留了本地输入。"/>}
        <DraftForm key={formVersion} courseId={courseId} current={draft} blocked={conflict || !draft.canEdit}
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
