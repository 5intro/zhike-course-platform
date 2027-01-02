import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Select, Space, Table } from 'antd';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, type PageResult } from '../../../shared/http/client';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import type { Course } from '../../course/public';
import { examApi } from '../api';
import { displayDate, examStatuses, studentStates, type Summary } from '../model';
import '../exam.css';

export default function ExamsPage() {
  const { user } = useAuth();
  const teacher = user?.role === 'TEACHER';
  const [courseId, setCourseId] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [page, setPage] = useState(1);
  const courses = useQuery({ queryKey: ['exam-courses', user?.id],
    queryFn: ({ signal }) => api<PageResult<Course>>('/courses?pageSize=100', { signal }) });
  const exams = useQuery({ queryKey: ['exams', user?.id, courseId, status, page],
    queryFn: ({ signal }) => examApi.list({ courseId, status, page }, signal) });
  const labels = new Map(courses.data?.items.map(course => [course.id, course.title]));
  return <>
    <PageHeader title="考试" count={exams.data?.total} actions={teacher ? <Link to="/exams/new"><Button type="primary">创建考试</Button></Link> : undefined}/>
    <div className="list-toolbar">
      <h2>考试列表</h2>
      <Space wrap>
        <Select aria-label="按课程筛选" placeholder="全部课程" allowClear loading={courses.isPending}
          options={courses.data?.items.map(course => ({ value: course.id, label: course.title }))}
          value={courseId} onChange={value => { setCourseId(value); setPage(1); }} style={{ minWidth: 180 }}/>
        <Select aria-label="按发布状态筛选" placeholder="全部状态" allowClear value={status}
          options={Object.entries(examStatuses).filter(([value]) => teacher || value !== 'DRAFT').map(([value, label]) => ({ value, label }))}
          onChange={value => { setStatus(value); setPage(1); }} style={{ minWidth: 145 }}/>
      </Space>
    </div>
    {courses.isError && <Failure error={courses.error} retry={() => void courses.refetch()}/>}
    {exams.isPending ? <Loading/> : exams.isError ? <Failure error={exams.error} retry={() => void exams.refetch()}/> :
      <Table<Summary> rowKey="id" dataSource={exams.data.items} scroll={{ x: 760 }}
        locale={{ emptyText: <EmptyState description={courseId || status ? '没有符合筛选条件的考试' : '暂无考试'}/> }}
        pagination={{ current: page, pageSize: exams.data.pageSize, total: exams.data.total, onChange: setPage, showSizeChanger: false }}
        columns={[
          { title: '考试名称', dataIndex: 'title', render: (title, row) => <Link to={`/exams/${row.id}`}>{title}</Link> },
          { title: '课程', render: (_, row) => labels.get(row.courseId) ?? '—' },
          { title: '开始（北京时间）', render: (_, row) => displayDate(row.opensAt) },
          { title: '结束（北京时间）', render: (_, row) => displayDate(row.endsAt) },
          { title: '时长', render: (_, row) => `${row.durationMinutes} 分钟` },
          { title: '状态', render: (_, row) => <StatusTag color={row.status === 'DRAFT' ? 'default' : 'green'}
            label={!teacher && row.studentState ? studentStates[row.studentState] : examStatuses[row.status]}/> },
        ]}/>}
  </>;
}
