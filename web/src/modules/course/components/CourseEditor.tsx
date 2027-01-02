import { useEffect } from 'react';
import { Form, Input, Modal, Select, Alert, Button } from 'antd';
import { choices, termLabel, useAcademicOptions } from '../../../shared/academicOptions';
import RichTextField from '../../../shared/ui/RichTextField';
import type { Course } from '../model';

export type CourseInput = Pick<Course, 'code' | 'term' | 'title' | 'intro' | 'syllabus' | 'version'>;
export default function CourseEditor({ open, course, saving, close, save }: { open: boolean; course?: Course; saving: boolean; close: () => void; save: (v: CourseInput) => void }) {
  const [form] = Form.useForm<CourseInput>();
  const options = useAcademicOptions(open);
  useEffect(() => { if (open) { form.resetFields(); form.setFieldsValue(course ?? { intro: '', syllabus: '', version: 0 }); } }, [open, course, form]);
  return <Modal open={open} title={course ? '编辑课程' : '创建课程'} onCancel={close} onOk={() => form.submit()} confirmLoading={saving} width={680} destroyOnHidden>
    <Form form={form} layout="vertical" onFinish={v => save({ ...v, version: course?.version ?? 0 })}>
      <Form.Item label="课程名称" name="title" rules={[{ required: true, whitespace: true, max: 120 }]}><Input placeholder="例如：数据结构与算法"/></Form.Item>
      {options.isError && <Alert type="error" message="目录加载失败" action={<Button onClick={() => options.refetch()}>重试</Button>}/>}
      <div className="two-columns">
        <Form.Item label="课程代码" name="code" rules={[{ required: true, message: '请选择课程代码' }]}>
          <Select showSearch placeholder="选择课程代码" loading={options.isLoading} optionFilterProp="label" options={choices(options.data?.codes, course?.code).map(o =>
              o.value === 'MUS101' ? { ...o, label: 'MUS101 · 和声课' } : o)}/>
        </Form.Item>
        <Form.Item label="开课学期" name="term" rules={[{ required: true, message: '请选择开课学期' }]}>
          <Select placeholder="选择开课学期" loading={options.isLoading}
            options={choices(options.data?.terms, course?.term).map(o => ({ ...o, label: termLabel(o.label) }))}/>
        </Form.Item>
      </div>
      <Form.Item label="课程简介" name="intro" rules={[{ max: 2000 }]}><Input.TextArea rows={3} showCount maxLength={2000}/></Form.Item>
      <Form.Item label="教学大纲" name="syllabus" rules={[{ max: 20000, message: '教学大纲过长' }]}><RichTextField/></Form.Item>
      <p className="form-hint">创建后进入草稿状态。关联班级并开放课程后，学生即可查看。</p>
    </Form>
  </Modal>;
}
