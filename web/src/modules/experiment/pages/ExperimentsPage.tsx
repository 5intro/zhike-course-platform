import { ArrowRightOutlined, CalendarOutlined, CodeOutlined, PlusOutlined } from '@ant-design/icons';
import { Button, Card, Pagination, Select, Space } from 'antd';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, type PageResult } from '../../../shared/http/client';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import type { Course } from '../../course/public';
import { labApi, labKeys } from '../api';
import { experimentBadge, formatScore, showDate } from '../model';
import '../experiment.css';

export default function ExperimentsPage() {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const teacher = user?.role === 'TEACHER';
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [paging, setPaging] = useState<{ courseId?: string; page: number }>({ page: 1 });
  const courses = useQuery({
    queryKey: ['lab', userId, 'course-filter'],
    queryFn: ({ signal }) => api<PageResult<Course>>('/courses?pageSize=100', { signal }),
  });
  const courseId = params.get('courseId') ?? courses.data?.items[0]?.id;
  const page = paging.courseId === courseId ? paging.page : 1;
  const experiments = useQuery({
    queryKey: labKeys.list(userId, courseId, page),
    enabled: Boolean(courseId),
    queryFn: ({ signal }) => labApi.list(courseId!, page, signal),
  });
  const courseNames = new Map(courses.data?.items.map(course => [course.id, course.title]));

  return <>
    <PageHeader title="实验与评测" count={experiments.data?.total}
      description={teacher ? '配置编程实验、发布任务并查看学生成绩。' : '选择编程实验，运行公开样例并提交正式评测。'}
      actions={teacher && <Button type="primary" icon={<PlusOutlined/>}
        onClick={() => navigate(courseId ? `/experiments/new?courseId=${encodeURIComponent(courseId)}` : '/experiments/new')}>创建实验</Button>}/>
    <div className="lab-list-heading">
      <h2>课程实验</h2>
      <Select aria-label="按课程筛选实验" placeholder="选择课程" showSearch
        loading={courses.isPending} value={courseId} optionFilterProp="label"
        options={[...courseNames].map(([value, label]) => ({ value, label }))}
        onChange={value => {
          setPaging({ courseId: value, page: 1 });
          setParams(value ? { courseId: value } : {});
        }}/>
    </div>
    {courses.isError && <div className="section-gap"><Failure error={courses.error} retry={() => courses.refetch()}/></div>}
    {!courseId && courses.isSuccess ? <EmptyState description="暂时没有可查看的课程"/>
      : !courseId && courses.isError ? null
      : experiments.isPending ? <Loading/> : experiments.isError
      ? <Failure error={experiments.error} retry={() => experiments.refetch()}/>
      : experiments.data.items.length === 0 ? <EmptyState description="这门课程暂时没有可见的实验"/>
      : <>
        <div className="lab-card-grid">
          {experiments.data.items.map(experiment => <Card className="lab-list-card" key={experiment.id}>
            <div className="lab-list-card-top">
              <span className="lab-card-icon" aria-hidden="true"><CodeOutlined/></span>
              <Space wrap>
                <StatusTag {...experimentBadge(experiment)}/>
                {teacher && experiment.status === 'PUBLISHED' && experiment.hasDraft && <StatusTag label="有待发布草稿" color="gold"/>}
              </Space>
            </div>
            <h3><Link to={`/experiments/${experiment.id}`}>{experiment.title}</Link></h3>
            {courseNames.get(experiment.courseId) && <div className="lab-course-name">{courseNames.get(experiment.courseId)}</div>}
            <div className="lab-list-card-dates"><CalendarOutlined aria-hidden="true"/><span>
              {showDate(experiment.opensAt)} 至 {showDate(experiment.closesAt)}
            </span></div>
            <div className="lab-list-card-footer">
              <span>{teacher ? 'C17' : `最高有效成绩 ${formatScore(experiment.highestScore)}`}</span>
              <Link to={`/experiments/${experiment.id}`}>{teacher ? '管理实验' : '查看实验'} <ArrowRightOutlined/></Link>
            </div>
          </Card>)}
        </div>
        {experiments.data.total > experiments.data.pageSize && <Pagination className="pagination"
          current={page} total={experiments.data.total} pageSize={experiments.data.pageSize} showSizeChanger={false}
          onChange={next => setPaging({ courseId, page: next })}/>}
      </>}
  </>;
}
