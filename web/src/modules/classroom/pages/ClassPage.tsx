import { termLabel } from '../../../shared/academicOptions';
import { useState } from 'react';
import { PageHeader } from '../../../shared/ui/Page';
import { App, Button, Card, Descriptions, Form, Input, Popconfirm, Space, Table, Tag } from 'antd';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, errorText, type PageResult } from '../../../shared/http/client';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import type { Classroom, Member } from '../public';
import type { Course } from '../../course/public';

export default function ClassPage() {
  const navigate = useNavigate();
  const { id } = useParams(); const { user } = useAuth(); const { message } = App.useApp(); const cache = useQueryClient(); const [page, setPage] = useState(1); const [form] = Form.useForm();
  const classroom = useQuery({ queryKey: ['class', user?.id, id], queryFn: ({ signal }) => api<Classroom>(`/classes/${id}`, { signal }) });
  const members = useQuery({ queryKey: ['members', user?.id, id, page], queryFn: ({ signal }) => api<PageResult<Member>>(`/classes/${id}/members?page=${page}`, { signal }) });
  const courses = useQuery({ queryKey: ['class-courses', user?.id, id], queryFn: ({ signal }) => api<Course[]>(`/classes/${id}/courses`, { signal }) });
  const refresh = () => { for (const key of ['class', 'classes', 'members', 'classes-picker', 'course-classes']) cache.invalidateQueries({ queryKey: [key] }); };
  const add = useMutation({ mutationFn: (data: { studentNo: string }) => api(`/classes/${id}/members`, { method: 'POST', body: data }), onSuccess: () => { form.resetFields(); refresh(); message.success('学生已加入班级'); }, onError: e => message.error(errorText(e)) });
  const remove = useMutation({ mutationFn: (studentId: string) => api(`/classes/${id}/members/${studentId}`, { method: 'DELETE' }), onSuccess: () => { refresh(); message.success('已移出班级，课程与历史记录保留'); }, onError: e => message.error(errorText(e)) });
  if (classroom.isPending) return <Loading/>; if (classroom.isError) return <Failure error={classroom.error} retry={() => classroom.refetch()}/>;
  const c = classroom.data;
  return <>
    <Link to="/classes" className="back-link">← 返回班级列表</Link>
    <PageHeader eyebrow="CLASSROOM" title={c.name} description={`${c.grade} 级 · ${c.major}`}
      actions={<Button type="primary" onClick={() => navigate(`/student-imports?classId=${id}`)}>导入学生名单</Button>}/>
    <Card className="section-gap"><Descriptions items={[{ key: 'teacher', label: '班主任', children: c.headTeacherName }, { key: 'count', label: '学生人数', children: `${c.studentCount} 人` }, { key: 'date', label: '成立日期', children: c.foundedOn }]}/></Card>
    <Card className="section-gap" title="关联课程" loading={courses.isPending}>{courses.isError ? <Failure error={courses.error} retry={() => courses.refetch()}/> : courses.data?.length ? <Space wrap>{courses.data.map(course => <Link key={course.id} to={`/courses/${course.id}`}><Tag>{course.title} · {termLabel(course.term)}</Tag></Link>)}</Space> : <span className="muted">尚未关联课程，请到课程详情中关联这个班级。</span>}</Card>
    <Card title="学生名单" extra={<span className="muted">按学号添加已有学生</span>}><Form form={form} layout="inline" className="section-gap" onFinish={v => add.mutate(v)}><Form.Item name="studentNo" rules={[{ required: true, pattern: /^[A-Za-z0-9_-]{1,40}$/, message: '请输入完整学号' }]}><Input aria-label="学生学号" placeholder="输入学号，保留前导零"/></Form.Item><Button htmlType="submit" loading={add.isPending}>添加已有学生</Button></Form>
      {members.isError ? <Failure error={members.error} retry={() => members.refetch()}/> : <Table rowKey="id" loading={members.isPending} dataSource={members.data?.items ?? []} columns={[
        { title: '学号', dataIndex: 'studentNo' }, { title: '姓名', dataIndex: 'displayName' }, { title: '账号状态', dataIndex: 'status', render: (s: string) => s === 'ACTIVE' ? '正常' : '已停用' }, { title: '操作', render: (_, m: Member) => <Popconfirm title="移出班级？" description="保留学生账号、选课资格和已有学习记录。" onConfirm={() => remove.mutate(m.id)}><Button type="link" danger loading={remove.isPending}>移除</Button></Popconfirm> },
      ]} pagination={{ current: page, pageSize: 20, total: members.data?.total, showSizeChanger: false, onChange: setPage }}/>}
    </Card>
  </>;
}
