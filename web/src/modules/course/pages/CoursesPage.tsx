import { useState } from 'react';
import { PageHeader, ListToolbar, StatusTag } from '../../../shared/ui/Page';
import { App, Button, Pagination } from 'antd';
import { ArrowRightOutlined, PlusOutlined, BookOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, errorText, type PageResult } from '../../../shared/http/client';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { questionCourseEntry, questionCoursesEmptyState } from '../../question/navigation';
import CourseEditor, { type CourseInput } from '../components/CourseEditor';
import { courseStatus, type Course } from '../model';

const pageSize = 12;

export default function CoursesPage({ mode = 'courses' }: { mode?: 'courses' | 'questions' }) {
  const { user } = useAuth();
  const { message } = App.useApp();
  const cache = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const choosingQuestionBank = mode === 'questions';
  const teacher = user?.role === 'TEACHER';
  const courses = useQuery({
    queryKey: ['courses', user?.id, page, search],
    queryFn: ({ signal }) => api<PageResult<Course>>(
      `/courses?page=${page}&pageSize=${pageSize}&q=${encodeURIComponent(search)}`, { signal },
    ),
  });
  const create = useMutation({
    mutationFn: (data: CourseInput) => api<Course>('/courses', { method: 'POST', body: data }),
    onSuccess: () => {
      setOpen(false);
      setPage(1);
      cache.invalidateQueries({ queryKey: ['courses'] });
      message.success('课程已创建，可以开始关联班级');
    },
    onError: e => message.error(errorText(e)),
  });
  const onSearch = (value: string) => {
    setSearch(value);
    setPage(1);
  };

  return <>
    {choosingQuestionBank
      ? <PageHeader title="题库" count={courses.data?.total} description="选择课程，进入该课程的题库。"/>
      : <>
        <PageHeader eyebrow="MY COURSES" title="我的课程" count={courses.data?.total}
          description={teacher ? '管理课程、授课班级与教学大纲。' : '查看已加入的课程和教学安排。'}
          actions={teacher && <Button type="primary" size="large" icon={<PlusOutlined/>}
            onClick={() => setOpen(true)}>创建课程</Button>}/>
        <div className="course-banner">
          <div>
            <span>学习，始于连接</span>
            <h2>{teacher ? '把课程与学生连接起来。' : '每一步积累，都让理解更深。'}</h2>
            <p>{teacher ? '创建课程、关联班级、导入名单，在同一个空间开启教学。' : '选择一门课程，查看教学大纲与课程安排。'}</p>
          </div>
          <BookOutlined className="banner-icon"/>
        </div>
      </>}
    <ListToolbar title={search ? '搜索结果' : '全部课程'} searchLabel="搜索课程" placeholder="按课程名称搜索"
      onSearch={onSearch}/>
    {courses.isPending ? <Loading/>
      : courses.isError ? <Failure error={courses.error} retry={() => courses.refetch()}/>
      : <>
        {courses.data.items.length > 0
          ? <div className="course-grid">
            {courses.data.items.map((course, index) => <CourseCard key={course.id} course={course}
              index={index} choosingQuestionBank={choosingQuestionBank} showShortcut={teacher && !choosingQuestionBank}/>)}
          </div>
          : <CoursesEmpty search={search} total={courses.data.total} choosingQuestionBank={choosingQuestionBank}
            teacher={teacher} resetPage={() => setPage(1)}/>}
        {courses.data.total > 0 && <Pagination className="pagination" current={page} pageSize={pageSize}
          total={courses.data.total} onChange={setPage} showSizeChanger={false}/>}
      </>}
    {teacher && !choosingQuestionBank && <CourseEditor open={open} saving={create.isPending}
      close={() => setOpen(false)} save={value => create.mutate(value)}/>}
  </>;
}

function CoursesEmpty({ search, total, choosingQuestionBank, teacher, resetPage }: {
  search: string;
  total: number;
  choosingQuestionBank: boolean;
  teacher: boolean;
  resetPage: () => void;
}) {
  if (choosingQuestionBank) {
    const { description, createGuidePath } = questionCoursesEmptyState(search, total);
    return <div className="question-entry-recovery">
      <EmptyState description={description}/>
      {createGuidePath && <Link to={createGuidePath}>前往我的课程</Link>}
      {total > 0 && <Button onClick={resetPage}>返回第一页</Button>}
    </div>;
  }
  if (total > 0) return <div className="question-entry-recovery">
    <EmptyState description="本页暂无课程，请选择其他页。"/>
    <Button onClick={resetPage}>返回第一页</Button>
  </div>;
  const emptyDescription = teacher ? '暂时没有课程，请选择「创建课程」。' : '暂时没有课程，教师开放并完成选课后将在这里显示';
  return <EmptyState description={search ? '没有找到匹配的课程' : emptyDescription}/>;
}

function CourseCard({ course, index, choosingQuestionBank, showShortcut }: {
  course: Course;
  index: number;
  choosingQuestionBank: boolean;
  showShortcut: boolean;
}) {
  const entry = questionCourseEntry(course);
  const courseLabel = `${course.title}（${course.code}，${course.term}）`;
  const primaryPath = choosingQuestionBank ? entry.to : `/courses/${course.id}`;
  const primaryLabel = choosingQuestionBank ? entry.label : '进入课程';

  return <article className={`course-card course-entry-card accent-${index % 3}`}>
    <Link to={primaryPath} className="course-card-main" aria-label={`${primaryLabel} ${courseLabel}`}>
      <div className="course-cover">
        <span className="course-code">{course.code}</span>
        <StatusTag {...courseStatus[course.status]}/>
        <span className="cover-symbol" aria-hidden="true">{course.title.slice(0, 1)}</span>
      </div>
      <div className="course-card-body">
        <span className="muted small">{course.term}</span>
        <h3>{course.title}</h3>
        {(!choosingQuestionBank || course.intro) && <p>{course.intro || '教学大纲与课程信息，进入课程查看。'}</p>}
        <div className="course-card-footer">
          <span>{course.teacherNames}</span>
          <span>{primaryLabel} <ArrowRightOutlined/></span>
        </div>
      </div>
    </Link>
    {showShortcut && <Link to={entry.to} className="question-entry-link" aria-label={`${entry.label} ${courseLabel}`}>
      {entry.label}
    </Link>}
  </article>;
}
