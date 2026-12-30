import { useState } from 'react';
import { App, Button, Form, Input, Modal, Table } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, errorText, type PageResult } from '../../../shared/http/client';
import { Failure } from '../../../shared/ui/Feedback';
import type { Classroom } from '../public';

export default function ClassesPage() {
  const { user } = useAuth(); const { message } = App.useApp(); const cache = useQueryClient(); const [form] = Form.useForm();
  const [page, setPage] = useState(1); const [grade, setGrade] = useState(''); const [open, setOpen] = useState(false);
  const classes = useQuery({ queryKey: ['classes', user?.id, page, grade], queryFn: ({ signal }) => api<PageResult<Classroom>>(`/classes?page=${page}&grade=${encodeURIComponent(grade)}`, { signal }) });
  const create = useMutation({ mutationFn: (value: unknown) => api('/classes', { method: 'POST', body: value }), onSuccess: () => { setOpen(false); form.resetFields(); cache.invalidateQueries({ queryKey: ['classes'] }); cache.invalidateQueries({ queryKey: ['classes-picker'] }); message.success('班级已创建'); }, onError: e => message.error(errorText(e)) });
  return <><div className="page-heading"><div><span className="eyebrow">CLASSES & STUDENTS</span><h1>班级与学生</h1><p>管理教学班级，查看学生名单与人数。</p></div><Button type="primary" size="large" icon={<PlusOutlined/>} onClick={() => setOpen(true)}>创建班级</Button></div>
    <div className="list-toolbar"><span className="muted">共 {classes.data?.total ?? '—'} 个班级</span><Input.Search placeholder="按年级筛选，如 2026" aria-label="按年级筛选" allowClear style={{ maxWidth: 300 }} onSearch={value => { setGrade(value); setPage(1); }}/></div>
    {classes.isError ? <Failure error={classes.error} retry={() => classes.refetch()}/> : <Table rowKey="id" loading={classes.isPending} dataSource={classes.data?.items ?? []} scroll={{ x: 760 }} columns={[
      { title: '班级名称', dataIndex: 'name', render: (name: string, c: Classroom) => <Link to={`/classes/${c.id}`}>{name}</Link> }, { title: '年级', dataIndex: 'grade' }, { title: '专业', dataIndex: 'major' }, { title: '班主任', dataIndex: 'headTeacherName' }, { title: '学生人数', dataIndex: 'studentCount', render: (n: number) => `${n} 人` }, { title: '成立日期', dataIndex: 'foundedOn' },
    ]} pagination={{ current: page, pageSize: 20, total: classes.data?.total, showSizeChanger: false, onChange: setPage }}/>}
    <Modal title="创建班级" open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()} confirmLoading={create.isPending} destroyOnHidden><Form form={form} layout="vertical" onFinish={v => create.mutate(v)}>
      <Form.Item label="班级名称" name="name" rules={[{ required: true, whitespace: true, max: 100 }]}><Input placeholder="例如：计算机科学与技术 1 班"/></Form.Item>
      <Form.Item label="年级" name="grade" rules={[{ required: true, whitespace: true, max: 20 }]}><Input placeholder="2026"/></Form.Item>
      <Form.Item label="专业" name="major" rules={[{ required: true, whitespace: true, max: 100 }]}><Input/></Form.Item>
      <Form.Item label="成立日期" name="foundedOn" rules={[{ required: true }]}><Input type="date"/></Form.Item><p className="form-hint">班主任为当前教师：{user?.displayName}。</p>
    </Form></Modal>
  </>;
}
