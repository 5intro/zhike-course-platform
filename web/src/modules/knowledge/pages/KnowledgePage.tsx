import { useState } from 'react';
import { Alert, App, Button, Card, List, Select, Space } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { ListToolbar, PageHeader, StatusTag } from '../../../shared/ui/Page';
import { GraphDiagram } from '../components/GraphDiagram';
import { KnowledgeEditor } from '../components/KnowledgeEditor';
import { NodeDetails, RelationsList } from '../components/KnowledgeLists';
import { openDraft, retainDraft, workspaceKey, type DraftChanges, type Editor, type EditorDraft } from '../editorPolicy';
import { filterGraph, type KnowledgeGraph, type KnowledgeNode } from '../model';
import { removeEdge, type SessionIdentity } from '../requests';
import { useKnowledgeAccess } from '../useKnowledgeAccess';
import './knowledge.css';

export default function KnowledgePage() {
  const { id } = useParams();
  const { user, error } = useAuth();
  if (!id || !user) return null;
  const scope = workspaceKey(user.id, user.role, id);
  return <KnowledgeWorkspace key={scope} scope={scope} courseId={id} user={user} authBlocked={!!error}/>;
}

function KnowledgeWorkspace({ scope, courseId, user, authBlocked }: {
  scope: string; courseId: string; user: SessionIdentity; authBlocked: boolean;
}) {
  const isTeacher = user.role === 'TEACHER';
  const [draft, setDraft] = useState<EditorDraft>();
  const access = useKnowledgeAccess(user, courseId, authBlocked, result => {
    setDraft(current => retainDraft(scope, current, result));
  });
  const { view } = access;
  const editor = isTeacher && view.mode === 'content' ? retainDraft(scope, draft, view) : undefined;
  const updateDraft = (patch?: DraftChanges) => {
    setDraft(current => {
      if (!current || current.editor !== editor?.editor) return current;
      return patch ? { ...current, ...patch } : undefined;
    });
  };

  // Unmount graph content and its dialogs (including their portals) while keeping the draft in memory.
  if (authBlocked) return null;

  return <>
    <Link to={`/courses/${encodeURIComponent(courseId)}`} className="back-link">← 返回课程</Link>
    {view.mode === 'recheck' && <AccessRecheck fetchStatus={view.fetchStatus} retry={access.reload}/>}
    {view.mode === 'failure' && <Failure error={view.error} retry={access.reload}/>}
    {view.mode === 'loading' && <Loading/>}
    {view.mode === 'content' && <KnowledgeContent data={view.data}
      writable={isTeacher && view.data.courseStatus !== 'ARCHIVED'}
      access={access} openEditor={target => setDraft(openDraft(scope, target))} editorOpen={!!editor}/>}
    {editor && view.mode === 'content' && <KnowledgeEditor draft={editor} graph={view.data}
      refreshError={access.refreshError} refreshing={access.refreshing} canWrite={access.canWrite}
      write={access.write} reload={access.reload}
      close={() => updateDraft()} update={updateDraft}/>}
  </>;
}

function AccessRecheck({ fetchStatus, retry }: { fetchStatus: 'fetching' | 'paused' | 'idle'; retry: () => void }) {
  if (fetchStatus === 'fetching') return <Alert type="info" showIcon message="正在复核课程访问权限"/>;
  const description = fetchStatus === 'paused' ? '网络连接暂停。恢复连接后可重新复核。' : '暂时无法确认课程访问权限，请重试。';
  return <Alert type="warning" showIcon message="课程访问权限待复核" description={description}
    action={<Button onClick={retry}>重新复核权限</Button>}/>;
}

function KnowledgeContent({ data, writable, access, openEditor, editorOpen }: {
  data: KnowledgeGraph;
  writable: boolean;
  access: ReturnType<typeof useKnowledgeAccess>;
  openEditor: (editor: Editor) => void;
  editorOpen: boolean;
}) {
  const { courseId } = data;
  const { refreshError, reload, canWrite, write } = access;
  const [chapterId, setChapterId] = useState<string>();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>();
  const { message } = App.useApp();
  const deletion = useMutation({
    mutationFn: (id: string) => write(context => removeEdge(courseId, id, context)),
    networkMode: 'always',
    retry: false,
    onSuccess: refreshed => { if (refreshed) message.success('关系已删除'); },
  });
  const { nodes, edges } = filterGraph(data, chapterId, query);
  const chapters = new Map(data.chapters.map(chapter => [chapter.id, chapter]));
  const byId = new Map(data.nodes.map(node => [node.id, node]));
  const detail = selected === undefined ? undefined : byId.get(selected);
  const openNode = (node: KnowledgeNode) => setSelected(node.id);
  const hasActivePair = data.nodes.filter(node => node.status === 'ACTIVE').length >= 2;

  return <>
    {refreshError && !editorOpen && <Failure error={refreshError} retry={reload}/>}
    <PageHeader title="课程知识图谱" status={<StatusTag label={writable ? '可编辑' : '只读'}/>}
      actions={writable && <Space wrap>
        <Button disabled={!canWrite} onClick={() => openEditor({ type: 'chapter' })}>新增章节</Button>
        <Button type="primary" disabled={!canWrite || !data.chapters.length}
          onClick={() => openEditor({ type: 'node', chapterId })}>新增知识点</Button>
        <Button disabled={!canWrite || !hasActivePair} onClick={() => openEditor({ type: 'edge' })}>新增关系</Button>
      </Space>}/>
    <Card className="section-gap">
      <ListToolbar title="知识点" searchLabel="搜索知识点名称或描述" onSearch={setQuery}
        filters={<Select aria-label="按章节筛选" placeholder="全部章节" allowClear value={chapterId} onChange={setChapterId}
          options={data.chapters.map(chapter => ({ value: chapter.id, label: chapter.name }))}/>}/>
      {nodes.length ? <>
        <GraphDiagram nodes={nodes} edges={edges} open={openNode}/>
        <List key={JSON.stringify([chapterId, query])} rowKey="id" dataSource={nodes}
          pagination={nodes.length > 10 ? { pageSize: 10 } : false}
          renderItem={node => <List.Item extra={<Button type="link" onClick={() => openNode(node)}>查看详情</Button>}>
            <Space wrap>
              <span>{node.name}</span>
              <span>{chapters.get(node.chapterId)?.name}</span>
              {node.status === 'INACTIVE' && <StatusTag label="停用"/>}
            </Space>
          </List.Item>}/>
      </> : <EmptyState description={chapterId || query ? '当前筛选没有知识点' : '本课程暂未录入知识点'}/>}
    </Card>
    <Card title={<h2>章节</h2>} className="section-gap">
      <List dataSource={data.chapters} rowKey="id" pagination={data.chapters.length > 10 ? { pageSize: 10 } : false}
        locale={{ emptyText: <EmptyState description="本课程暂未录入章节"/> }}
        renderItem={chapter => <List.Item extra={writable &&
          <Button type="link" disabled={!canWrite} onClick={() => openEditor({ type: 'chapter', current: chapter })}>编辑章节</Button>}>
          <Button type="link" onClick={() => setChapterId(chapter.id)}>{chapter.name}</Button>
        </List.Item>}/>
    </Card>
    {deletion.isError && <Failure error={deletion.error} retry={reload}/>}
    <RelationsList key={JSON.stringify([chapterId, query])} edges={edges} nodes={byId}
      pending={deletion.isPending ? deletion.variables : undefined}
      disabled={!canWrite}
      remove={writable ? async id => { await deletion.mutateAsync(id).catch(() => undefined); } : undefined}/>
    {detail && <NodeDetails node={detail} chapter={chapters.get(detail.chapterId)?.name} close={() => setSelected(undefined)}
      edit={canWrite ? () => { setSelected(undefined); openEditor({ type: 'node', current: detail }); } : undefined}/>}
  </>;
}
