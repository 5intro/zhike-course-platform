import { Alert, Button, Card, Form, Input, InputNumber, Select, Space } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Classroom } from '../../classroom/public';
import type { Course } from '../../course/public';
import { ApiError, api, type PageResult } from '../../../shared/http/client';
import { Failure } from '../../../shared/ui/Feedback';
import { labApi, labKeys } from '../api';
import { beijingDateInput, checkCases, fromBeijingDateInput, requestFor, type ActionRequest, type ExperimentDetail, type ExperimentInput } from '../model';

interface Props {
  userId: string;
  experiment?: ExperimentDetail;
  initialCourseId?: string;
}

const emptyCase = { visibility: 'PUBLIC' as const, stdin: '', expectedOutput: '' };
const dateRules = [{ required: true, message: '请选择北京时间' }];
const fieldNames = [
  'courseId', 'title', 'classIds', 'opensAt', 'closesAt', 'description', 'inputDescription',
  'outputDescription', 'timeLimitMs', 'memoryLimitMiB', 'knowledgePointIds', 'cases',
] as const satisfies readonly (keyof ExperimentInput)[];

export default function ExperimentForm({ userId, experiment, initialCourseId }: Props) {
  const [form] = Form.useForm<ExperimentInput>();
  const courseId = Form.useWatch('courseId', form) as string | undefined;
  const cache = useQueryClient();
  const navigate = useNavigate();
  const draftRevision = useRef(experiment?.version);
  const request = useRef<ActionRequest | undefined>(undefined);
  const saving = useRef(false);
  const courses = useQuery({
    queryKey: ['lab', userId, 'course-picker'],
    queryFn: ({ signal }) => api<PageResult<Course>>('/courses?pageSize=100', { signal }),
  });
  const classes = useQuery({
    queryKey: ['lab', userId, 'class-picker', courseId],
    enabled: Boolean(courseId),
    queryFn: ({ signal }) => api<Classroom[]>(`/courses/${courseId}/classes`, { signal }),
  });
  const knowledge = useQuery({
    queryKey: ['lab', userId, 'knowledge-picker', courseId],
    enabled: Boolean(courseId),
    queryFn: ({ signal }) => labApi.knowledgePoints(courseId!, signal),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: (value: ExperimentInput) => {
      if (experiment) return labApi.edit(experiment.id, { ...value, version: draftRevision.current });
      request.current = requestFor(request.current, value);
      return labApi.create(value, request.current.key);
    },
    onSuccess: async detail => {
      cache.setQueryData(labKeys.detail(userId, detail.id), detail);
      await cache.invalidateQueries({ queryKey: [...labKeys.all(userId), 'list'] });
      navigate(`/experiments/${detail.id}`, { replace: true });
    },
    onError: error => {
      if (error instanceof ApiError && error.fieldErrors) {
        const fields = error.fieldErrors;
        form.setFields(fieldNames.flatMap(name => fields[name] ? [{ name, errors: [fields[name]] }] : []));
      }
    },
    onSettled: () => { saving.current = false; },
  });

  function save(formValue: ExperimentInput) {
    if (saving.current) return;
    let opensAt: string;
    let closesAt: string;
    try {
      opensAt = fromBeijingDateInput(formValue.opensAt);
      closesAt = fromBeijingDateInput(formValue.closesAt);
    } catch {
      form.setFields([{ name: 'closesAt', errors: ['请输入有效的开始和截止时间'] }]);
      return;
    }
    if (Date.parse(opensAt) >= Date.parse(closesAt)) {
      form.setFields([{ name: 'closesAt', errors: ['截止时间必须晚于开始时间'] }]);
      return;
    }
    const cases = (formValue.cases ?? []).map(item => ({
      stdin: item.stdin ?? '', expectedOutput: item.expectedOutput ?? '', visibility: item.visibility,
    }));
    const caseError = checkCases(cases);
    if (caseError) {
      form.setFields([{ name: 'cases', errors: [caseError] }]);
      return;
    }
    saving.current = true;
    mutation.mutate({
      ...formValue, courseId: experiment?.courseId ?? formValue.courseId, title: formValue.title.trim(),
      description: formValue.description.trim(), inputDescription: formValue.inputDescription.trim(),
      outputDescription: formValue.outputDescription.trim(), opensAt, closesAt, cases,
      knowledgePointIds: formValue.knowledgePointIds ?? [],
    });
  }

  const initialValues = experiment ? {
    ...experiment, opensAt: beijingDateInput(experiment.opensAt), closesAt: beijingDateInput(experiment.closesAt),
  } : {
    courseId: initialCourseId, classIds: [], knowledgePointIds: [], timeLimitMs: 1000, memoryLimitMiB: 64, cases: [],
  };
  const changedElsewhere = Boolean(experiment && experiment.version !== draftRevision.current);

  return <Form form={form} layout="vertical" initialValues={initialValues} disabled={mutation.isPending}
    onValuesChange={changed => {
      if ('courseId' in changed) form.setFieldsValue({ classIds: [], knowledgePointIds: [] });
    }} onFinish={save} scrollToFirstError>
    <Space direction="vertical" size="middle" className="lab-stack">
      {mutation.isError && <Failure error={mutation.error}/>}
      {changedElsewhere && <Alert type="warning" showIcon message="实验已在其他页面更新"
        description="请先记录当前输入，再重新打开编辑页核对最新版本。"/>}
      <Card title="基本信息">
        <Form.Item name="title" label="实验名称" rules={[{ required: true, whitespace: true, max: 120 }]}>
          <Input maxLength={120} placeholder="输入实验名称"/>
        </Form.Item>
        <div className="lab-form-row">
          <Form.Item name="courseId" label="所属课程" rules={[{ required: true, message: '请选择课程' }]}>
            <Select disabled={Boolean(experiment)} placeholder="选择课程" showSearch optionFilterProp="label"
              loading={courses.isPending}
              options={courses.data?.items.map(item => ({ value: item.id, label: item.title, disabled: item.status === 'ARCHIVED' }))}/>
          </Form.Item>
          <Form.Item name="classIds" label="参与班级" rules={[{ required: true, type: 'array', min: 1, max: 50, message: '请选择 1 至 50 个班级' }]}>
            <Select mode="multiple" disabled={!courseId} placeholder="选择已关联的班级" optionFilterProp="label"
              loading={classes.isFetching} maxCount={50}
              options={classes.data?.map(item => ({ value: item.id, label: item.name }))}/>
          </Form.Item>
        </div>
        {courses.isError && !experiment && <Failure error={courses.error} retry={() => courses.refetch()}/>}
        {classes.isError && <Failure error={classes.error} retry={() => classes.refetch()}/>}
        {courseId && classes.data?.length === 0 && <Alert showIcon type="info" message="这门课程没有关联班级，请先在课程详情关联班级。"/>}
        <div className="lab-form-row">
          <Form.Item name="opensAt" label="开放时间（北京时间）" rules={dateRules}>
            <Input type="datetime-local" step={1}/>
          </Form.Item>
          <Form.Item name="closesAt" label="截止时间（北京时间）" rules={dateRules}>
            <Input type="datetime-local" step={1}/>
          </Form.Item>
        </div>
        <Form.Item name="knowledgePointIds" label="课程知识点">
          <Select mode="multiple" disabled={!courseId || knowledge.isError}
            placeholder="选择知识点（可选）" optionFilterProp="label" loading={knowledge.isFetching} maxCount={50}
            options={knowledge.data?.map(item => ({ value: item.id, label: item.name }))}/>
        </Form.Item>
        {knowledge.isError && <Alert showIcon type="warning"
          message="课程知识点暂时不可选"
          description={experiment?.knowledgePointIds.length
            ? '现有知识点已保留。若无法保存，请在知识点服务恢复后重试。'
            : '可以先保存不关联知识点的实验。'}
          action={<Button onClick={() => knowledge.refetch()}>重新读取</Button>}/>}
      </Card>
      <Card title="题目与限制">
        <Form.Item name="description" label="实验题目" rules={[{ required: true, whitespace: true, max: 12000 }]}>
          <Input.TextArea maxLength={12000} autoSize={{ minRows: 4, maxRows: 12 }}/>
        </Form.Item>
        <div className="lab-form-row">
          <Form.Item name="inputDescription" label="输入说明" rules={[{ required: true, whitespace: true, max: 4000 }]}>
            <Input.TextArea maxLength={4000} autoSize={{ minRows: 3, maxRows: 10 }}/>
          </Form.Item>
          <Form.Item name="outputDescription" label="输出说明" rules={[{ required: true, whitespace: true, max: 4000 }]}>
            <Input.TextArea maxLength={4000} autoSize={{ minRows: 3, maxRows: 10 }}/>
          </Form.Item>
        </div>
        <div className="lab-form-row">
          <Form.Item name="timeLimitMs" label="每用例时间上限（毫秒）" rules={[{ required: true, type: 'number', min: 50, max: 5000 }]}>
            <InputNumber min={50} max={5000} precision={0} className="lab-full-width"/>
          </Form.Item>
          <Form.Item name="memoryLimitMiB" label="内存上限（MiB）" rules={[{ required: true, type: 'number', min: 16, max: 128 }]}>
            <InputNumber min={16} max={128} precision={0} className="lab-full-width"/>
          </Form.Item>
        </div>
      </Card>
      <Card title="测试用例" extra="发布前至少需要 1 个隐藏用例">
        <Form.List name="cases">
          {(fields, { add, remove }, { errors }) => <>
            {fields.map((field, index) => <div className="lab-case-form" key={field.key}>
              <div className="lab-case-form-heading">
                <h3>用例 {index + 1}</h3>
                <Button aria-label={`移除用例 ${index + 1}`} icon={<DeleteOutlined/>} type="text"
                  onClick={() => remove(field.name)}>移除</Button>
              </div>
              <Form.Item name={[field.name, 'visibility']} label="可见范围" rules={[{ required: true }]}>
                <Select options={[{ value: 'PUBLIC', label: '公开样例' }, { value: 'HIDDEN', label: '隐藏用例' }]}/>
              </Form.Item>
              <div className="lab-form-row">
                <Form.Item name={[field.name, 'stdin']} label="标准输入">
                  <Input.TextArea className="lab-mono" autoSize={{ minRows: 3, maxRows: 8 }} spellCheck={false}/>
                </Form.Item>
                <Form.Item name={[field.name, 'expectedOutput']} label="期望输出">
                  <Input.TextArea className="lab-mono" autoSize={{ minRows: 3, maxRows: 8 }} spellCheck={false}/>
                </Form.Item>
              </div>
            </div>)}
            <Form.ErrorList errors={errors}/>
            <Button icon={<PlusOutlined/>} onClick={() => add({ ...emptyCase })} disabled={fields.length >= 10}>添加用例</Button>
          </>}
        </Form.List>
      </Card>
      <div className="lab-form-actions"><Button onClick={() => navigate(experiment ? `/experiments/${experiment.id}` : '/experiments')}>取消</Button>
        <Button type="primary" htmlType="submit" loading={mutation.isPending} disabled={changedElsewhere}>保存草稿</Button></div>
    </Space>
  </Form>;
}
