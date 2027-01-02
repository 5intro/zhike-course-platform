import type { ReactNode } from 'react';
import { App, Button, Form, Input, InputNumber, Modal, Select } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { ApiError } from '../../../shared/http/client';
import { Failure } from '../../../shared/ui/Feedback';
import { editVersion, type DraftChanges, type EditorDraft } from '../editorPolicy';
import { edgeLabel, type KnowledgeGraph } from '../model';
import { createEdge, saveChapter, saveNode, type ChapterFields, type EdgeFields, type KnowledgeWrite, type NodeFields } from '../requests';
import type { RunKnowledgeWrite } from '../useKnowledgeAccess';

interface DialogProps {
  draft: EditorDraft;
  refreshError: Error | null;
  refreshing: boolean;
  canWrite: boolean;
  write: RunKnowledgeWrite;
  close: () => void;
  update: (patch: DraftChanges) => void;
  reload: () => void;
}

interface Revision {
  latest?: number;
  summary: ReactNode;
}

function WriteDialog<T extends NonNullable<EditorDraft['fields']>>({
  title, initial, save, revision, draft, refreshError, refreshing, canWrite, write, close, update, reload, children,
}: DialogProps & {
  title: string; initial: Partial<T>; save: (value: T, write: KnowledgeWrite, version?: number) => Promise<unknown>;
  revision?: Revision; children: ReactNode;
}) {
  const [form] = Form.useForm();
  const { confirmed, error } = draft;
  const { message } = App.useApp();
  const mutation = useMutation({
    mutationFn: (value: T) => write(context => save(value, context, confirmed), close),
    networkMode: 'always',
    retry: false,
    onSuccess: refreshed => { if (refreshed) message.success('已保存'); },
    onError: failure => {
      update({ error: failure });
      if (failure instanceof ApiError && failure.fieldErrors) {
        form.setFields(Object.entries(failure.fieldErrors).map(([name, detail]) => ({ name, errors: [detail] })));
      }
    },
  });
  const version = editVersion(confirmed, revision?.latest, error);
  const saveDisabled = !canWrite || refreshing || !!refreshError || version.blocked;
  return <Modal open title={title} okText="保存" cancelText="取消" confirmLoading={mutation.isPending}
    okButtonProps={{ disabled: saveDisabled }} cancelButtonProps={{ disabled: mutation.isPending }}
    onOk={() => form.submit()} onCancel={() => { if (!mutation.isPending) close(); }}>
    <Form<T> form={form} layout="vertical" initialValues={{ ...initial, ...draft.fields }} disabled={mutation.isPending}
      onValuesChange={(_, fields) => update({ fields })}
      onFinish={value => {
        if (!saveDisabled && !mutation.isPending) {
          update({ fields: value, error: undefined });
          mutation.mutate(value);
        }
      }}>
      {children}
    </Form>
    {error && <Failure error={error}/>}
    {refreshError && <Failure error={refreshError} retry={reload}/>}
    {version.blocked && <div>
      <p>本次输入已保留。刷新后请核对服务器上的最新内容。</p>
      <Button onClick={reload} loading={refreshing}>刷新列表</Button>
      {version.confirm !== undefined && !refreshError && <>
        {revision?.summary}
        <Button disabled={refreshing || mutation.isPending} onClick={() => {
          update({ confirmed: version.confirm, error: undefined });
        }}>保留输入并采用版本 {version.confirm}</Button>
      </>}
      {revision && revision.latest === undefined && !refreshing && !refreshError && <p>当前记录已不可用。</p>}
    </div>}
  </Modal>;
}

export function KnowledgeEditor({ graph, ...dialog }: DialogProps & { graph: KnowledgeGraph }) {
  const { editor } = dialog.draft;
  const { courseId } = graph;
  if (editor.type === 'chapter') {
    const { current } = editor;
    const latest = current && graph.chapters.find(chapter => chapter.id === current.id);
    return <WriteDialog<ChapterFields> {...dialog} title={current ? '编辑章节' : '新增章节'}
      initial={current ? { name: current.name, sortOrder: current.sortOrder } : { sortOrder: 0 }}
      revision={current && { latest: latest?.version,
        summary: latest && <dl><dt>章节名称</dt><dd>{latest.name}</dd><dt>显示顺序</dt><dd>{latest.sortOrder}</dd></dl> }}
      save={(value, write, version) => saveChapter(courseId, value,
        current && { id: current.id, version: version ?? current.version }, write)}>
      <NameField label="章节名称"/>
      <Form.Item name="sortOrder" label="显示顺序" rules={[{ required: true }, { type: 'integer', min: 0, max: 2147483647 }]}>
        <InputNumber min={0} max={2147483647} precision={0}/>
      </Form.Item>
    </WriteDialog>;
  }
  if (editor.type === 'node') {
    const { current } = editor;
    const latest = current && graph.nodes.find(node => node.id === current.id);
    const chapterOptions = graph.chapters.map(chapter => ({ value: chapter.id, label: chapter.name }));
    const initial: Partial<NodeFields> = current
      ? { chapterId: current.chapterId, name: current.name, description: current.description, status: current.status }
      : { chapterId: editor.chapterId ?? graph.chapters[0]?.id, status: 'ACTIVE', description: '' };
    return <WriteDialog<NodeFields> {...dialog} title={current ? '编辑知识点' : '新增知识点'}
      initial={initial}
      revision={current && { latest: latest?.version, summary: latest && <dl>
        <dt>所属章节</dt><dd>{chapterOptions.find(chapter => chapter.value === latest.chapterId)?.label}</dd>
        <dt>知识点名称</dt><dd>{latest.name}</dd>
        <dt>描述</dt><dd className="knowledge-description">{latest.description || '无'}</dd>
        <dt>状态</dt><dd>{latest.status === 'ACTIVE' ? '启用' : '停用'}</dd>
      </dl> }}
      save={(value, write, version) => saveNode(courseId, value,
        current && { id: current.id, version: version ?? current.version }, write)}>
      <Form.Item name="chapterId" label="所属章节" rules={[{ required: true }]}><Select options={chapterOptions}/></Form.Item>
      <NameField label="知识点名称"/>
      <Form.Item name="description" label="描述"><Input.TextArea maxLength={2000} rows={4} showCount/></Form.Item>
      <Form.Item name="status" label="状态" rules={[{ required: true }]}>
        <Select options={[{ value: 'ACTIVE', label: '启用' }, { value: 'INACTIVE', label: '停用' }]}/>
      </Form.Item>
    </WriteDialog>;
  }
  const chapters = new Map(graph.chapters.map(chapter => [chapter.id, chapter.name]));
  const nodeOptions = graph.nodes.filter(node => node.status === 'ACTIVE')
    .map(node => ({ value: node.id, label: `${chapters.get(node.chapterId)} · ${node.name}` }));
  const isActiveEndpoint = (value?: string) => nodeOptions.some(node => node.value === value);
  const activeEndpoint = {
    validator: (_: unknown, value?: string) => !value || isActiveEndpoint(value)
      ? Promise.resolve() : Promise.reject(new Error('请选择启用的知识点')),
  };
  const { sourceId, targetId } = dialog.draft.fields ?? {};
  const canSave = dialog.canWrite && sourceId !== targetId && isActiveEndpoint(sourceId) && isActiveEndpoint(targetId);
  return <WriteDialog<EdgeFields> key={dialog.draft.edgeReset ?? 0}
    {...dialog} canWrite={canSave} title="新增关系" initial={{ kind: 'PREREQUISITE' }}
    save={(value, write) => createEdge(courseId, value, write)}>
    <Form.Item name="kind" label="关系类型" rules={[{ required: true }]}>
      <Select options={Object.entries(edgeLabel).map(([value, label]) => ({ value, label }))}/>
    </Form.Item>
    <Form.Item name="sourceId" label="起点（先修关系中的先学知识点）" rules={[{ required: true }, activeEndpoint]}>
      <Select showSearch optionFilterProp="label" options={nodeOptions}/>
    </Form.Item>
    <Form.Item name="targetId" label="终点" dependencies={['sourceId']} rules={[
      { required: true }, activeEndpoint,
      ({ getFieldValue }) => ({
        validator: (_, value) => value && value === getFieldValue('sourceId')
          ? Promise.reject(new Error('请选择另一个知识点')) : Promise.resolve(),
      }),
    ]}>
      <Select showSearch optionFilterProp="label" options={nodeOptions}/>
    </Form.Item>
  </WriteDialog>;
}

function NameField({ label }: { label: string }) {
  return <Form.Item name="name" label={label} rules={[{ required: true, whitespace: true, max: 120 }]}>
    <Input maxLength={120}/>
  </Form.Item>;
}
