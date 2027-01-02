import { Button, Form, Input, Select, Space } from 'antd';
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, ApiError } from '../../../shared/http/client';
import { Failure } from '../../../shared/ui/Feedback';
import type { Classroom } from '../../classroom/public';
import { draftTargets, rebaseDraft, shanghaiInstant, type Draft, type DraftInput } from '../model';

interface Props {
  courseId: string;
  current?: Draft;
  saving: boolean;
  blocked?: boolean;
  error: unknown;
  save: (input: DraftInput) => void;
}

export function DraftForm({ courseId, current, saving, blocked, error, save }: Props) {
  const { user } = useAuth();
  const [form] = Form.useForm<DraftInput>();
  const linked = useQuery({
    queryKey: ['course-classes', user?.id, courseId],
    queryFn: ({ signal }) => api<Classroom[]>(`/courses/${courseId}/classes`, { signal }),
  });
  const canChangeTargets = current?.publishedVersion == null;
  const initial = current ? {
    ...current.draft,
    ...draftTargets(current),
    knowledgeIds: current.knowledgeIds,
    reason: '',
  } : { classIds: [], knowledgeIds: [], reason: '' };

  useEffect(() => {
    if (current?.publishedVersion != null) form.setFieldsValue(draftTargets(current));
  }, [current, form]);

  const submit = (values: DraftInput) => {
    if (blocked) return;
    const input = rebaseDraft(values, current);
    const opensAt = shanghaiInstant(input.opensAt);
    const dueAt = shanghaiInstant(input.dueAt);
    if (Date.parse(opensAt) >= Date.parse(dueAt)) {
      form.setFields([{ name: 'dueAt', errors: ['截止时间必须晚于开放时间'] }]);
      return;
    }
    save({
      expectedVersion: input.expectedVersion,
      title: input.title.trim(), requirements: input.requirements.trim(), reason: (input.reason ?? '').trim(),
      opensAt, dueAt, classIds: input.classIds, knowledgeIds: input.knowledgeIds,
    });
  };
  const classOptions = (linked.data ?? []).map(item => ({ value: item.id, label: item.name }));
  for (const id of current?.classIds ?? []) {
    if (!classOptions.some(option => option.value === id)) classOptions.push({ value: id, label: `班级 ${id}` });
  }
  const fieldError = (name: keyof DraftInput) => {
    const detail = error instanceof ApiError ? error.fieldErrors?.[name] : undefined;
    return detail ? { validateStatus: 'error' as const, help: detail } : {};
  };

  return <Space direction="vertical" size="middle" style={{ display: 'flex' }}>
    {error ? <Failure error={error}/> : null}
    {linked.isError && <Failure error={linked.error} retry={() => linked.refetch()}/>}
    <Form form={form} layout="vertical" initialValues={initial} onFinish={submit} disabled={saving || blocked}>
      <Form.Item name="title" label="标题" rules={[{ required: true, whitespace: true, max: 120 }]} {...fieldError('title')}>
        <Input maxLength={120}/>
      </Form.Item>
      <Form.Item name="requirements" label="作业要求"
        rules={[{ required: true, whitespace: true, max: 8000 }]} {...fieldError('requirements')}>
        <Input.TextArea rows={6} maxLength={8000} showCount/>
      </Form.Item>
      <Space wrap align="start">
        <Form.Item name="opensAt" label="开放时间（北京时间）" rules={[{ required: true }]} {...fieldError('opensAt')}>
          <Input type="datetime-local" step="0.001" readOnly={!canChangeTargets}/>
        </Form.Item>
        <Form.Item name="dueAt" label="截止时间（北京时间）" rules={[{ required: true }]} {...fieldError('dueAt')}>
          <Input type="datetime-local" step="0.001" readOnly={!canChangeTargets}/>
        </Form.Item>
      </Space>
      <Form.Item name="classIds" label="目标班级" {...fieldError('classIds')}>
        <Select mode="multiple" options={classOptions} loading={linked.isPending} maxCount={100}
          disabled={!canChangeTargets || saving || blocked} optionFilterProp="label"/>
      </Form.Item>
      <Form.Item name="knowledgeIds" label="待校验的知识点编号" {...fieldError('knowledgeIds')}
        rules={[{ validator: (_, ids: string[] = []) => ids.every(id => /^[1-9][0-9]{0,18}$/.test(id))
          ? Promise.resolve() : Promise.reject(new Error('请输入正整数编号')) }]}>
        <Select mode="tags" maxCount={100} tokenSeparators={[',', '，']}/>
      </Form.Item>
      {current && <Form.Item name="reason" label="修订原因"
        rules={[{ required: true, whitespace: true, max: 500 }]} {...fieldError('reason')}>
        <Input maxLength={500}/>
      </Form.Item>}
      <Button type="primary" htmlType="submit" loading={saving}>保存草稿</Button>
    </Form>
  </Space>;
}
