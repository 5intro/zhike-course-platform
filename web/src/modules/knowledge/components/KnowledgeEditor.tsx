import { useState, type ReactNode } from 'react';
import { App, Button, Form, Input, InputNumber, Modal, Select } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { ApiError } from '../../../shared/http/client';
import { Failure } from '../../../shared/ui/Feedback';
import { accessDenied, editVersion } from '../editorPolicy';
import { edgeLabel, type Chapter, type KnowledgeGraph, type KnowledgeNode } from '../model';
import { createEdge, saveChapter, saveNode, type ChapterFields, type EdgeFields, type NodeFields } from '../requests';

export type Editor =
  | { type: 'chapter'; current?: Chapter }
  | { type: 'node'; current?: KnowledgeNode; chapterId?: string }
  | { type: 'edge' };

interface DialogProps {
  refreshError: Error | null;
  refreshing: boolean;
  deny: (error: Error) => void;
  close: () => void;
  saved: () => Promise<void>;
  reload: () => void;
}

interface Revision {
  original: number;
  latest?: number;
  summary: ReactNode;
}

function WriteDialog<T extends object>({
  title, initial, save, revision, refreshError, refreshing, deny, close, saved, reload, children,
}: DialogProps & {
  title: string; initial: Partial<T>; save: (value: T, version?: number) => Promise<unknown>;
  revision?: Revision; children: ReactNode;
}) {
  const [form] = Form.useForm();
  const [confirmed, setConfirmed] = useState(revision?.original);
  const { message } = App.useApp();
  const mutation = useMutation({
    mutationFn: (value: T) => save(value, confirmed),
    retry: false,
    onSuccess: async () => {
      await saved();
      close();
      message.success('已保存');
    },
    onError: error => {
      if (accessDenied(error)) {
        deny(error);
        return;
      }
      if (error instanceof ApiError && error.fieldErrors) {
        form.setFields(Object.entries(error.fieldErrors).map(([name, detail]) => ({ name, errors: [detail] })));
      }
    },
  });
  const conflict = mutation.error instanceof ApiError && mutation.error.status === 409;
  const version = editVersion(confirmed, revision?.latest, mutation.error);
  const saveDisabled = refreshing || !!refreshError || version.blocked;
  return <Modal open title={title} okText="保存" cancelText="取消" confirmLoading={mutation.isPending}
    okButtonProps={{ disabled: saveDisabled }} cancelButtonProps={{ disabled: mutation.isPending }}
    onOk={() => form.submit()} onCancel={() => { if (!mutation.isPending) close(); }}>
    <Form<T> form={form} layout="vertical" initialValues={initial} disabled={mutation.isPending}
      onFinish={value => { if (!saveDisabled && !mutation.isPending) mutation.mutate(value); }}>
      {children}
    </Form>
    {mutation.isError && <Failure error={mutation.error}/>}
    {refreshError && <Failure error={refreshError} retry={reload}/>}
    {(version.blocked || conflict) && <div>
      <p>本次输入已保留。刷新后请核对服务器上的最新内容。</p>
      <Button onClick={reload} loading={refreshing}>刷新列表</Button>
      {version.confirm !== undefined && !refreshError && <>
        {revision?.summary}
        <Button disabled={refreshing || mutation.isPending} onClick={() => {
          setConfirmed(version.confirm);
          mutation.reset();
        }}>保留输入并采用版本 {version.confirm}</Button>
      </>}
      {revision && revision.latest === undefined && !refreshing && !refreshError && <p>当前记录已不可用。</p>}
    </div>}
  </Modal>;
}

export function KnowledgeEditor({ editor, graph, ...dialog }: DialogProps & { editor: Editor; graph: KnowledgeGraph }) {
  const { courseId } = graph;
  if (editor.type === 'chapter') {
    const { current } = editor;
    const latest = current && graph.chapters.find(chapter => chapter.id === current.id);
    return <WriteDialog<ChapterFields> {...dialog} title={current ? '编辑章节' : '新增章节'}
      initial={current ? { name: current.name, sortOrder: current.sortOrder } : { sortOrder: 0 }}
      revision={current && { original: current.version, latest: latest?.version,
        summary: latest && <dl><dt>章节名称</dt><dd>{latest.name}</dd><dt>显示顺序</dt><dd>{latest.sortOrder}</dd></dl> }}
      save={(value, version) => saveChapter(courseId, value, current && { id: current.id, version: version ?? current.version })}>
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
      revision={current && { original: current.version, latest: latest?.version, summary: latest && <dl>
        <dt>所属章节</dt><dd>{chapterOptions.find(chapter => chapter.value === latest.chapterId)?.label}</dd>
        <dt>知识点名称</dt><dd>{latest.name}</dd>
        <dt>描述</dt><dd className="knowledge-description">{latest.description || '无'}</dd>
        <dt>状态</dt><dd>{latest.status === 'ACTIVE' ? '启用' : '停用'}</dd>
      </dl> }}
      save={(value, version) => saveNode(courseId, value, current && { id: current.id, version: version ?? current.version })}>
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
  return <WriteDialog<EdgeFields> {...dialog} title="新增关系" initial={{ kind: 'PREREQUISITE' }}
    save={value => createEdge(courseId, value)}>
    <Form.Item name="kind" label="关系类型" rules={[{ required: true }]}>
      <Select options={Object.entries(edgeLabel).map(([value, label]) => ({ value, label }))}/>
    </Form.Item>
    <Form.Item name="sourceId" label="起点（先修关系中的先学知识点）" rules={[{ required: true }]}>
      <Select showSearch optionFilterProp="label" options={nodeOptions}/>
    </Form.Item>
    <Form.Item name="targetId" label="终点" dependencies={['sourceId']} rules={[
      { required: true },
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
