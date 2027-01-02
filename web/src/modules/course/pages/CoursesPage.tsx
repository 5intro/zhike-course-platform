import { termLabel } from '../../../shared/academicOptions';
import { useState } from 'react';
import { PageHeader, ListToolbar, StatusTag } from '../../../shared/ui/Page';
import { App, Button, Pagination } from 'antd';
import { ArrowRightOutlined, PlusOutlined, BookOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, errorText, type PageResult } from '../../../shared/http/client';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import CourseEditor, { type CourseInput } from '../components/CourseEditor';
import { courseStatus, type Course } from '../model';

export default function CoursesPage() {
  const { user } = useAuth(); const { message } = App.useApp(); const cache = useQueryClient();
  const [page, setPage] = useState(1); const [search, setSearch] = useState(''); const [open, setOpen] = useState(false);
  const courses = useQuery({ queryKey: ['courses', user?.id, page, search], queryFn: ({ signal }) => api<PageResult<Course>>(`/courses?page=${page}&pageSize=12&q=${encodeURIComponent(search)}`, { signal }) });
  const create = useMutation({ mutationFn: (data: CourseInput) => api<Course>('/courses', { method: 'POST', body: data }), onSuccess: () => { setOpen(false); setPage(1); cache.invalidateQueries({ queryKey: ['courses'] }); message.success('课程已创建，可以开始关联班级'); }, onError: e => message.error(errorText(e)) });
  return <>
    <PageHeader eyebrow="MY COURSES" title="我的课程" count={courses.data?.total}
      description={user?.role === 'TEACHER' ? '管理课程、授课班级与教学大纲。' : '查看已加入的课程和教学安排。'}
      actions={user?.role === 'TEACHER' && <Button type="primary" size="large" icon={<PlusOutlined/>} onClick={() => setOpen(true)}>创建课程</Button>}/>
    <div className="course-banner"><div><span>学习，始于连接</span><h2>{user?.role === 'TEACHER' ? '把课程与学生连接起来。' : '每一步积累，都让理解更深。'}</h2><p>{user?.role === 'TEACHER' ? '创建课程、关联班级、导入名单，在同一个空间开启教学。' : '选择一门课程，查看教学大纲与课程安排。'}</p></div><BookOutlined className="banner-icon"/></div>
    <ListToolbar title={search ? '搜索结果' : '全部课程'} searchLabel="搜索课程" placeholder="按课程名称搜索"
      onSearch={value => { setSearch(value); setPage(1); }}/>
    {courses.isPending ? <Loading/> : courses.isError ? <Failure error={courses.error} retry={() => courses.refetch()}/> : courses.data.items.length === 0 ? <EmptyState description={search ? '没有找到匹配的课程' : '暂时没有课程，教师开放并完成选课后将在这里显示'}/> : <>
      <div className="course-grid">{courses.data.items.map((c, i) => <Link to={`/courses/${c.id}`} className={`course-card accent-${i % 3}`} key={c.id}><div className="course-cover"><span className="course-code">{c.code}</span><StatusTag {...courseStatus[c.status]}/><span className="cover-symbol">{c.title.slice(0, 1)}</span></div><div className="course-card-body"><span className="muted small">{termLabel(c.term)}</span><h3>{c.title}</h3><p>{c.intro || '教学大纲与课程信息，进入课程查看。'}</p><div className="course-card-footer"><span>{c.teacherNames}</span><span>进入课程 <ArrowRightOutlined/></span></div></div></Link>)}</div>
      <Pagination className="pagination" current={page} pageSize={12} total={courses.data.total} onChange={setPage} showSizeChanger={false}/>
    </>}
    <CourseEditor open={open} saving={create.isPending} close={() => setOpen(false)} save={value => create.mutate(value)}/>
  </>;
}
