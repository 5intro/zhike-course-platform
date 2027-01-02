import { useState } from 'react';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import { App, Button, Card, Descriptions, List, Popconfirm, Select, Space } from 'antd';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, errorText, type PageResult } from '../../../shared/http/client';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { RichText } from '../../../shared/ui/RichTextField';
import CourseEditor, { type CourseInput } from '../components/CourseEditor';
import { type Course, courseStatus } from '../model';
import type { Classroom } from '../../classroom/public';
import { courseQuestionPath } from '../../question/public';

export default function CoursePage() {
  const { id } = useParams(); const { user } = useAuth(); const teacher = user?.role === 'TEACHER'; const navigate = useNavigate(); const cache = useQueryClient(); const { message } = App.useApp();
  const [editing, setEditing] = useState(false); const [classId, setClassId] = useState<string>();
  const course = useQuery({ queryKey: ['course', user?.id, id], queryFn: ({ signal }) => api<Course>(`/courses/${id}`, { signal }) });
  const linked = useQuery({ queryKey: ['course-classes', user?.id, id], queryFn: ({ signal }) => api<Classroom[]>(`/courses/${id}/classes`, { signal }) });
  const classes = useQuery({ queryKey: ['classes-picker', user?.id], enabled: teacher, queryFn: ({ signal }) => api<PageResult<Classroom>>('/classes?pageSize=100', { signal }) });
  const refresh = () => { cache.invalidateQueries({ queryKey: ['course'] }); cache.invalidateQueries({ queryKey: ['courses'] }); cache.invalidateQueries({ queryKey: ['course-classes'] }); };
  const update = useMutation({ mutationFn: (value: CourseInput) => api(`/courses/${id}`, { method: 'PATCH', body: value }), onSuccess: () => { refresh(); setEditing(false); message.success('课程已保存'); }, onError: e => message.error(errorText(e)) });
  const transition = useMutation({ mutationFn: (action: string) => api(`/courses/${id}/${action}`, { method: 'POST' }), onSuccess: () => { refresh(); message.success('课程状态已更新'); }, onError: e => message.error(errorText(e)) });
  const remove = useMutation({ mutationFn: () => api(`/courses/${id}`, { method: 'DELETE' }), onSuccess: () => { cache.invalidateQueries({ queryKey: ['courses'] }); navigate('/courses'); message.success('空草稿已删除'); }, onError: e => message.error(errorText(e)) });
  const link = useMutation({ mutationFn: () => api(`/courses/${id}/classes`, { method: 'POST', body: { classId } }), onSuccess: () => { refresh(); setClassId(undefined); message.success('班级已关联，现有学生已选入课程'); }, onError: e => message.error(errorText(e)) });
  if (course.isPending) return <Loading/>; if (course.isError) return <Failure error={course.error} retry={() => course.refetch()}/>;
  const c = course.data;
  return <>
    <Link to="/courses" className="back-link">← 返回我的课程</Link>
    <PageHeader eyebrow={`${c.code} / ${c.term}`} title={c.title} status={<StatusTag {...courseStatus[c.status]}/>}
      actions={
        <Space wrap>
          <Link to={`/courses/${c.id}/assignments`}>查看作业</Link>
          {teacher && <>
            <Link to={courseQuestionPath(c.id)}>题库</Link>
            {c.status !== 'ARCHIVED' && <Button onClick={() => setEditing(true)}>编辑课程</Button>}
            {c.status === 'DRAFT' && <>
              <Button type="primary" loading={transition.isPending} onClick={() => transition.mutate('open')}>开放课程</Button>
              <Popconfirm title="删除没有关联记录的草稿？" onConfirm={() => remove.mutate()}>
                <Button danger loading={remove.isPending}>删除</Button>
              </Popconfirm>
            </>}
            {c.status === 'OPEN' && (
              <Popconfirm title="归档后课程将只读，确认归档？" onConfirm={() => transition.mutate('archive')}>
                <Button loading={transition.isPending}>归档课程</Button>
              </Popconfirm>
            )}
          </>}
        </Space>
      }/>
    <div className="detail-grid"><div><Card title="课程介绍" className="section-gap"><p className="course-intro">{c.intro || '教师尚未填写课程介绍。'}</p><Descriptions size="small" column={2} items={[{ key: 'teacher', label: '授课教师', children: c.teacherNames }, { key: 'term', label: '开课学期', children: c.term }]}/></Card><Card title="教学大纲">{c.syllabus ? <RichText html={c.syllabus}/> : <p className="muted">教学大纲待完善。</p>}</Card></div>
      <Card title="关联班级">{linked.isError ? <Failure error={linked.error} retry={() => linked.refetch()}/> : <List loading={linked.isPending} dataSource={linked.data ?? []} locale={{ emptyText: '尚未关联班级' }} renderItem={item => <List.Item><List.Item.Meta title={teacher ? <Link to={`/classes/${item.id}`}>{item.name}</Link> : item.name} description={`${item.grade} · ${item.studentCount} 人`}/></List.Item>}/>}
        {teacher && c.status !== 'ARCHIVED' && <div className="link-class"><Select aria-label="选择班级" placeholder="选择要关联的班级" value={classId} onChange={setClassId} loading={classes.isPending} options={(classes.data?.items ?? []).filter(x => !linked.data?.some(y => y.id === x.id)).map(x => ({ value: x.id, label: `${x.grade} · ${x.name}` }))}/><Button block onClick={() => link.mutate()} disabled={!classId} loading={link.isPending}>关联并同步选课</Button><Link to="/classes">创建新班级 →</Link>{classes.isError && <Failure error={classes.error}/>}</div>}
      </Card></div>
    <CourseEditor open={editing} course={c} saving={update.isPending} close={() => setEditing(false)} save={v => update.mutate(v)}/>
  </>;
}
