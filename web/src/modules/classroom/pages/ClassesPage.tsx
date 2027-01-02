import { useState } from 'react';
import { PageHeader, ListToolbar } from '../../../shared/ui/Page';
import { App, Button, Form, Input, Modal, Table, Select } from 'antd';
import { choices, useAcademicOptions } from '../../../shared/academicOptions';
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
  const options = useAcademicOptions(open);
  const selectedGrade = Form.useWatch('grade', form);
  const major = Form.useWatch('major', form);
  const section = Form.useWatch('section', form);
  const className = major && selectedGrade && section ? major + ' ' + selectedGrade.slice(-2) + section + ' 班' : '';
  const classes = useQuery({ queryKey: ['classes', user?.id, page, grade], queryFn: ({ signal }) => api<PageResult<Classroom>>(`/classes?page=${page}&grade=${encodeURIComponent(grade)}`, { signal }) });
  const create = useMutation({ mutationFn: (value: unknown) => api('/classes', { method: 'POST', body: value }), onSuccess: () => { setOpen(false); form.resetFields(); cache.invalidateQueries({ queryKey: ['classes'] }); cache.invalidateQueries({ queryKey: ['classes-picker'] }); message.success('班级已创建'); }, onError: e => message.error(errorText(e)) });
  return <>
    <PageHeader eyebrow="CLASSES & STUDENTS" title="班级与学生" count={classes.data?.total}
      description="管理教学班级，查看学生名单与人数。"
      actions={<Button type="primary" size="large" icon={<PlusOutlined/>} onClick={() => setOpen(true)}>创建班级</Button>}/>
    <ListToolbar title={grade ? '筛选结果' : '全部班级'} searchLabel="按年级筛选" placeholder="按年级筛选，如 2026"
      onSearch={value => { setGrade(value); setPage(1); }}/>
    {classes.isError ? <Failure error={classes.error} retry={() => classes.refetch()}/> : <Table rowKey="id" loading={classes.isPending} dataSource={classes.data?.items ?? []} scroll={{ x: 760 }} columns={[
      { title: '班级名称', dataIndex: 'name', render: (name: string, c: Classroom) => <Link to={`/classes/${c.id}`}>{name}</Link> }, { title: '年级', dataIndex: 'grade' }, { title: '专业', dataIndex: 'major' }, { title: '班主任', dataIndex: 'headTeacherName' }, { title: '学生人数', dataIndex: 'studentCount', render: (n: number) => `${n} 人` }, { title: '成立日期', dataIndex: 'foundedOn' },
    ]} pagination={{ current: page, pageSize: 20, total: classes.data?.total, showSizeChanger: false, onChange: setPage }}/>}
    <Modal title="创建班级" open={open} onCancel={() => setOpen(false)} onOk={() => form.submit()}
      okButtonProps={{ disabled: !options.data || options.isError }} confirmLoading={create.isPending} destroyOnHidden>
      <Form form={form} layout="vertical" preserve={false}
        onFinish={({ grade, major, foundedOn }) => create.mutate({ name: className, grade, major, foundedOn })}>
        {options.isError && <Failure error={options.error} retry={() => options.refetch()}/>}
        <Form.Item label="专业" name="major" rules={[{ required: true, message: '请选择专业' }]}>
          <Select showSearch placeholder="选择专业" loading={options.isLoading} options={choices(options.data?.majors)}/>
        </Form.Item>
        <div className="two-columns">
          <Form.Item label="年级" name="grade" rules={[{ required: true, message: '请选择年级' }]}>
            <Select placeholder="选择年级" options={choices(options.data?.grades)}/>
          </Form.Item>
          <Form.Item label="班号" name="section" rules={[{ required: true, message: '请选择班号' }]}>
            <Select showSearch placeholder="选择班号" options={choices(options.data?.sections)}/>
          </Form.Item>
        </div>
        <Form.Item label="班级名称"><Input readOnly value={className} placeholder="按专业、年级和班号自动生成"/></Form.Item>
        <Form.Item label="成立日期" name="foundedOn" rules={[
          { required: true, message: '请选择成立日期' },
          { validator: (_, date) => date && options.data && date > options.data.today
              ? Promise.reject(new Error('成立日期不能晚于今天')) : Promise.resolve() },
        ]}>
          <Input type="date" max={options.data?.today} disabled={!options.data}/>
        </Form.Item>
        <p className="form-hint">班主任为当前教师：{user?.displayName}。</p>
    </Form></Modal>
  </>;
}
