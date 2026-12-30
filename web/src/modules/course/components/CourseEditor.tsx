import { useEffect } from 'react';
import { Form, Input, Modal } from 'antd';
import RichTextField from '../../../shared/ui/RichTextField';
import type { Course } from '../model';

export type CourseInput = Pick<Course, 'code' | 'term' | 'title' | 'intro' | 'syllabus' | 'version'>;
export default function CourseEditor({ open, course, saving, close, save }: { open: boolean; course?: Course; saving: boolean; close: () => void; save: (v: CourseInput) => void }) {
  const [form] = Form.useForm<CourseInput>();
  useEffect(() => { if (open) { form.resetFields(); form.setFieldsValue(course ?? { intro: '', syllabus: '', version: 0 }); } }, [open, course, form]);
  return <Modal open={open} title={course ? '编辑课程' : '创建课程'} onCancel={close} onOk={() => form.submit()} confirmLoading={saving} width={680} destroyOnHidden>
    <Form form={form} layout="vertical" onFinish={v => save({ ...v, version: course?.version ?? 0 })}>
      <Form.Item label="课程名称" name="title" rules={[{ required: true, whitespace: true, max: 120 }]}><Input placeholder="例如：数据结构与算法"/></Form.Item>
      <div className="two-columns"><Form.Item label="课程代码" name="code" rules={[{ required: true, whitespace: true, max: 40 }]}><Input placeholder="CS101"/></Form.Item><Form.Item label="开课学期" name="term" rules={[{ required: true, whitespace: true, max: 40 }]}><Input placeholder="例如：2026–2027 第一学期"/></Form.Item></div>
      <Form.Item label="课程简介" name="intro" rules={[{ max: 2000 }]}><Input.TextArea rows={3} showCount maxLength={2000}/></Form.Item>
      <Form.Item label="教学大纲" name="syllabus" rules={[{ max: 20000, message: '教学大纲过长' }]}><RichTextField/></Form.Item>
      <p className="form-hint">创建后进入草稿状态。关联班级并开放课程后，学生即可查看。</p>
    </Form>
  </Modal>;
}
