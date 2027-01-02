import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Checkbox, Form, Input, InputNumber, List, Pagination, Select, Space } from 'antd';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, ApiError, type PageResult } from '../../../shared/http/client';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import type { Classroom } from '../../classroom/public';
import type { Course } from '../../course/public';
import { examApi } from '../api';
import { questionTypes, type ExamDetail, type ExamDraft, type SelectedQuestion } from '../model';
import '../exam.css';

type Metadata = Omit<ExamDraft, 'version' | 'questions'>;

function shanghaiInput(instant: string) {
  return new Date(Date.parse(instant) + 8 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

function Editor({ current, courseHint }: { current?: ExamDetail; courseHint?: string }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [form] = Form.useForm<Metadata>();
  const courseId = Form.useWatch('courseId', form);
  const [paper, setPaper] = useState<SelectedQuestion[]>(current?.questions ?? []);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const createKey = useRef<string | null>(null);
  const draftVersion = useRef(current?.exam.version ?? 0).current;
  const initial: Partial<Metadata> = current ? {
    courseId: current.exam.courseId, title: current.exam.title, classIds: current.classIds,
    opensAt: shanghaiInput(current.exam.opensAt), endsAt: shanghaiInput(current.exam.endsAt),
    durationMinutes: current.exam.durationMinutes, showSolutions: current.exam.showSolutions,
  } : { courseId: courseHint, durationMinutes: 60, showSolutions: false };
  const courses = useQuery({ queryKey: ['exam-courses', user?.id],
    queryFn: ({ signal }) => api<PageResult<Course>>('/courses?pageSize=100', { signal }) });
  const classes = useQuery({ queryKey: ['course-classes', user?.id, courseId], enabled: !!courseId,
    queryFn: ({ signal }) => api<Classroom[]>(`/courses/${courseId}/classes`, { signal }) });
  const bank = useQuery({ queryKey: ['exam-bank', user?.id, courseId, search, page], enabled: !!courseId,
    staleTime: 0,
    queryFn: ({ signal }) => examApi.bank(courseId, search, page, signal) });
  const save = useMutation({ mutationFn: (value: Metadata) => {
    createKey.current ??= crypto.randomUUID();
    return examApi.save({
      ...value, opensAt: new Date(value.opensAt + '+08:00').toISOString(),
      endsAt: new Date(value.endsAt + '+08:00').toISOString(),
      version: draftVersion, questions: paper,
    }, current?.exam.id, createKey.current);
  }, onSuccess: detail => {
    void cache.invalidateQueries({ queryKey: ['exams', user?.id] });
    cache.setQueryData(['exam-detail', user?.id, detail.exam.id], detail);
    navigate(`/exams/${detail.exam.id}`);
  } });
  const total = paper.reduce((sum, row) => sum + Math.round(row.points * 100), 0) / 100;
  return <>
    <Link className="back-link" to={current ? `/exams/${current.exam.id}` : '/exams'}>← 返回</Link>
    <PageHeader title={current ? '编辑考试' : '创建考试'}/>
    <Form form={form} layout="vertical" initialValues={initial} onFinish={value => save.mutate(value)}
      onValuesChange={() => { createKey.current = null; }}>
      <div className="exam-editor-grid">
        <div className="exam-stack">
          <Card title="考试设置">
            {courses.isError && <Failure error={courses.error} retry={() => void courses.refetch()}/>}
            <Form.Item label="考试名称" name="title" rules={[{ required: true, whitespace: true, message: '请输入考试名称' }]}>
              <Input maxLength={120}/>
            </Form.Item>
            <Form.Item label="所属课程" name="courseId" rules={[{ required: true, message: '请选择课程' }]}>
              <Select disabled={!!current} loading={courses.isPending} showSearch optionFilterProp="label"
                onChange={() => { form.setFieldValue('classIds', []); setPaper([]); setSearch(''); setPage(1); }}
                options={courses.data?.items.filter(x => x.status !== 'ARCHIVED').map(x => ({ value: x.id, label: x.title }))}/>
            </Form.Item>
            {classes.isError && <Failure error={classes.error} retry={() => void classes.refetch()}/>}
            <Form.Item label="应考班级" name="classIds" rules={[{ required: true, type: 'array', min: 1, message: '至少选择一个课程班级' }]}>
              <Select mode="multiple" disabled={!courseId} loading={classes.isFetching}
                options={classes.data?.map(x => ({ value: x.id, label: x.name }))}/>
            </Form.Item>
            <div className="exam-statistics">
              <Form.Item label="开始时间（北京时间）" name="opensAt" rules={[{ required: true, message: '请选择开始时间' }]}>
                <Input type="datetime-local" step={60}/>
              </Form.Item>
              <Form.Item label="结束时间（北京时间）" name="endsAt" dependencies={['opensAt']} rules={[
                { required: true, message: '请选择结束时间' },
                ({ getFieldValue }) => ({ validator: (_, value: string | undefined) =>
                  !value || value > getFieldValue('opensAt') ? Promise.resolve() : Promise.reject(new Error('结束时间必须晚于开始时间')) }),
              ]}><Input type="datetime-local" step={60}/></Form.Item>
              <Form.Item label="答题时长（分钟）" name="durationMinutes" rules={[{ required: true, type: 'integer', min: 1, max: 1440 }]}>
                <InputNumber min={1} max={1440} precision={0} style={{ width: '100%' }}/>
              </Form.Item>
            </div>
            <Form.Item name="showSolutions" valuePropName="checked"><Checkbox>成绩发布后允许学生查看参考答案与解析</Checkbox></Form.Item>
          </Card>
          <Card title="从题库选题">
            {!courseId ? <EmptyState description="请选择课程后加载题库"/> :
              <div className="exam-stack">
                <Input.Search aria-label="搜索试题" placeholder="搜索题干" allowClear
                  onSearch={value => { setSearch(value.trim()); setPage(1); }}/>
                <Button onClick={() => void bank.refetch()} loading={bank.isFetching}>刷新题库</Button>
                {bank.isPending ? <Loading/> : bank.isError ? <Failure error={bank.error} retry={() => void bank.refetch()}/> :
                  <>
                    <List dataSource={bank.data.items} locale={{ emptyText: '没有符合条件的试题' }}
                      renderItem={row => <List.Item actions={[<Button key="add" disabled={paper.length >= 50 || paper.some(item => item.questionId === row.id)}
                        onClick={() => { createKey.current = null; setPaper([...paper, { questionId: row.id, points: 10 }]); }}>加入试卷</Button>]}>
                        <List.Item.Meta title={row.stem} description={<StatusTag label={questionTypes[row.type]}/>}/>
                      </List.Item>}/>
                    <Pagination current={page} pageSize={bank.data.pageSize} total={bank.data.total} onChange={setPage} showSizeChanger={false}/>
                  </>}
              </div>}
          </Card>
        </div>
        <Card title="组卷清单" extra={<StatusTag label={`${total} / 100 分`} color={total === 100 ? 'green' : 'default'}/>}>
          <div className="exam-stack">
            {paper.length === 0 && <EmptyState description="尚未选题"/>}
            {paper.map((row, index) => <div className="exam-row" key={row.questionId}>
              <span>{index + 1}. 题目 {row.questionId}</span>
              <Space><InputNumber aria-label={`第 ${index + 1} 题分值`} min={0.01} max={100} precision={2} value={row.points}
                onChange={points => { if (points !== null) { createKey.current = null; setPaper(paper.map(item => item === row ? { ...item, points } : item)); } }}/>
                <Button type="text" danger onClick={() => { createKey.current = null; setPaper(paper.filter(item => item !== row)); }}>移除</Button>
              </Space>
            </div>)}
            {total !== 100 && <Alert type="info" message="可先保存草稿。发布时总分须为 100 分。"/>}
            {save.isError && <Failure error={save.error}/>}
            <Button type="primary" htmlType="submit" loading={save.isPending}>保存草稿</Button>
          </div>
        </Card>
      </div>
    </Form>
  </>;
}

export default function ExamEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const detail = useQuery({ queryKey: ['exam-detail', user?.id, id], enabled: !!id,
    queryFn: ({ signal }) => examApi.detail(id!, signal) });
  if (!id) return <Editor courseHint={params.get('courseId') ?? undefined}/>;
  if (detail.isPending) return <Loading/>;
  if (detail.isError) return <Failure error={detail.error} retry={() => void detail.refetch()}/>;
  if (detail.data.exam.status !== 'DRAFT') return <Failure error={new ApiError(409, 'EXAM_LOCKED', '已发布考试不可编辑')}/>;
  return <Editor key={id} current={detail.data}/>;
}
