import { useState } from 'react';
import { App, Button, Card, List, Select, Space } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { ListToolbar, PageHeader, StatusTag } from '../../../shared/ui/Page';
import { GraphDiagram } from '../components/GraphDiagram';
import { KnowledgeEditor, type Editor } from '../components/KnowledgeEditor';
import { NodeDetails, RelationsList } from '../components/KnowledgeLists';
import { checkGraphAccess, graphView, writeAccessAction, type GraphAccess } from '../editorPolicy';
import { filterGraph, type KnowledgeGraph, type KnowledgeNode } from '../model';
import { knowledgeKey, readGraph, removeEdge } from '../requests';
import './knowledge.css';

export default function KnowledgePage() {
  const { id } = useParams();
  const { user } = useAuth();
  if (!id || !user) return null;
  return <KnowledgeWorkspace key={JSON.stringify([user.id, user.role, id])} courseId={id} userId={user.id} isTeacher={user.role === 'TEACHER'}/>;
}

function KnowledgeWorkspace({ courseId, userId, isTeacher }: { courseId: string; userId: string; isTeacher: boolean }) {
  const cache = useQueryClient();
  const key = knowledgeKey(userId, courseId);
  // A failed refetch can retain data, but only a data update can confirm access for this visit.
  const [entryUpdateCount] = useState(() => cache.getQueryState(key)?.dataUpdateCount ?? 0);
  const graph = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => checkGraphAccess(courseId, readGraph(courseId, signal)),
    refetchOnMount: 'always',
    retry: false,
  });
  const updatedSinceEntry = (cache.getQueryState(key)?.dataUpdateCount ?? 0) > entryUpdateCount;
  const readError = graph.isFetchedAfterMount ? graph.error : null;
  const view = graphView(graph.data, readError, updatedSinceEntry);
  const reload = () => { void graph.refetch(); };
  const filter = { queryKey: key, exact: true };
  const refresh = () => cache.invalidateQueries(filter);
  const writeFailed = (error: Error) => {
    const action = writeAccessAction(error);
    if (action === 'recheck') return refresh();
    if (action === 'deny') {
      void cache.cancelQueries(filter);
      cache.setQueryData<GraphAccess>(key, { mode: 'failure', error });
    }
  };

  return <>
    <Link to={`/courses/${encodeURIComponent(courseId)}`} className="back-link">← 返回课程</Link>
    {view.mode === 'failure' ? <Failure error={view.error} retry={reload}/> : view.mode === 'content' ?
      <KnowledgeContent data={view.data} writable={isTeacher && view.data.courseStatus !== 'ARCHIVED'}
        refreshError={readError} refreshing={graph.isFetching || graph.isPaused} writeFailed={writeFailed}
        reload={reload} refresh={refresh}/> : <Loading/>}
  </>;
}

function KnowledgeContent({ data, writable, refreshError, refreshing, writeFailed, reload, refresh }: {
  data: KnowledgeGraph;
  writable: boolean;
  refreshError: Error | null;
  refreshing: boolean;
  writeFailed: (error: Error) => void | Promise<void>;
  reload: () => void;
  refresh: () => Promise<void>;
}) {
  const { courseId } = data;
  const [chapterId, setChapterId] = useState<string>();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string>();
  const [editor, setEditor] = useState<Editor>();
  const { message } = App.useApp();
  const canWrite = writable && !refreshing && !refreshError;
  const deletion = useMutation({
    mutationFn: (id: string) => removeEdge(courseId, id),
    retry: false,
    onSuccess: async () => { await refresh(); message.success('关系已删除'); },
    onError: writeFailed,
  });
  const showEditor = writable && editor;
  const { nodes, edges } = filterGraph(data, chapterId, query);
  const chapters = new Map(data.chapters.map(chapter => [chapter.id, chapter]));
  const byId = new Map(data.nodes.map(node => [node.id, node]));
  const detail = selected === undefined ? undefined : byId.get(selected);
  const openNode = (node: KnowledgeNode) => setSelected(node.id);
  const hasActivePair = data.nodes.filter(node => node.status === 'ACTIVE').length >= 2;

  return <>
    {refreshError && !showEditor && <Failure error={refreshError} retry={reload}/>}
    <PageHeader title="课程知识图谱" status={<StatusTag label={writable ? '可编辑' : '只读'}/>}
      actions={writable && <Space wrap>
        <Button disabled={!canWrite} onClick={() => setEditor({ type: 'chapter' })}>新增章节</Button>
        <Button type="primary" disabled={!canWrite || !data.chapters.length}
          onClick={() => setEditor({ type: 'node', chapterId })}>新增知识点</Button>
        <Button disabled={!canWrite || !hasActivePair} onClick={() => setEditor({ type: 'edge' })}>新增关系</Button>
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
          <Button type="link" disabled={!canWrite} onClick={() => setEditor({ type: 'chapter', current: chapter })}>编辑章节</Button>}>
          <Button type="link" onClick={() => setChapterId(chapter.id)}>{chapter.name}</Button>
        </List.Item>}/>
    </Card>
    {deletion.isError && <Failure error={deletion.error} retry={reload}/>}
    <RelationsList key={JSON.stringify([chapterId, query])} edges={edges} nodes={byId}
      pending={deletion.isPending ? deletion.variables : undefined}
      remove={canWrite ? async id => { await deletion.mutateAsync(id).catch(() => undefined); } : undefined}/>
    {detail && <NodeDetails node={detail} chapter={chapters.get(detail.chapterId)?.name} close={() => setSelected(undefined)}
      edit={canWrite ? () => { setSelected(undefined); setEditor({ type: 'node', current: detail }); } : undefined}/>}
    {showEditor && <KnowledgeEditor editor={showEditor} graph={data} close={() => setEditor(undefined)}
      refreshError={refreshError} refreshing={refreshing} writeFailed={writeFailed} saved={refresh} reload={reload}/>}
  </>;
}
