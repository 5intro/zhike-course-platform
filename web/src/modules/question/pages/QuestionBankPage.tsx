import { useState } from 'react';
import { App, Button, Pagination, Select, Space } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { ListToolbar, PageHeader, StatusTag } from '../../../shared/ui/Page';
import { getCatalog, getQuestions, pageSize } from '../api';
import QuestionEditor from '../components/QuestionEditor';
import QuestionHistory from '../components/QuestionHistory';
import QuestionPreview from '../components/QuestionPreview';
import QuestionRevision from '../components/QuestionRevision';
import QuestionRow from '../components/QuestionRow';
import QuestionStatusDialog from '../components/QuestionStatusDialog';
import TypeNameEditor from '../components/TypeNameEditor';
import { difficulties, questionStatuses, type Filters, type Summary } from '../model';
import './question-bank.css';

type QuestionAction =
  | { kind: 'create' | 'rename' }
  | { kind: 'preview' | 'revise' | 'history'; id: string }
  | { kind: 'status'; question: Summary };

export default function QuestionBankPage() {
  const { id } = useParams();
  const { user } = useAuth();
  if (!user || !id || !/^[1-9][0-9]{0,18}$/.test(id)) {
    return <EmptyState description="课程不存在或无权访问"/>;
  }
  return <QuestionBank key={`${user.id}:${id}`} userId={user.id} courseId={id}/>;
}

function QuestionBank({ userId, courseId }: { userId: string; courseId: string }) {
  const { message } = App.useApp();
  const cache = useQueryClient();
  const [filters, setFilters] = useState<Filters>({ page: 1, q: '' });
  const [action, setAction] = useState<QuestionAction>();
  const catalogKey = ['question-types', userId, courseId];
  const listKey = ['questions', userId, courseId];
  const catalog = useQuery({
    queryKey: catalogKey,
    queryFn: ({ signal }) => getCatalog(courseId, signal),
    staleTime: 0,
  });
  const questions = useQuery({
    queryKey: [...listKey, filters],
    queryFn: ({ signal }) => getQuestions(courseId, filters, signal),
    enabled: catalog.isSuccess,
    staleTime: 0,
  });
  const filter = (changes: Partial<Filters>) => setFilters(previous => ({ ...previous, ...changes, page: 1 }));
  const close = () => setAction(undefined);
  const refreshList = () => {
    filter({});
    void cache.invalidateQueries({ queryKey: listKey });
  };
  const saved = (text: string) => {
    close();
    if (action?.kind === 'rename') void cache.invalidateQueries({ queryKey: catalogKey });
    else refreshList();
    message.success(text);
  };

  if (catalog.isPending) return <Loading/>;
  if (catalog.isError) return <Failure error={catalog.error} retry={() => catalog.refetch()}/>;
  const { types, courseTitle, readOnly } = catalog.data;
  const total = questions.data?.total;
  const filtered = filters.typeCode || filters.difficulty || filters.status || filters.q;
  return <section className="question-bank">
    <Link className="back-link" to={`/courses/${courseId}`}>← 返回课程</Link>
    <PageHeader title="课程题库" eyebrow={courseTitle} count={total}
      status={readOnly && <StatusTag label="已归档 · 只读"/>}
      actions={!readOnly && <Space wrap>
        <Button onClick={() => setAction({ kind: 'rename' })}>修改题型名称</Button>
        <Button type="primary" onClick={() => setAction({ kind: 'create' })}>新建试题</Button>
      </Space>}/>
    <ListToolbar title={filtered ? '筛选结果' : '全部试题'} searchLabel="搜索题干"
      onSearch={q => filter({ q })} filters={<Space wrap>
        <Select aria-label="题型" placeholder="全部题型" allowClear value={filters.typeCode}
          onChange={typeCode => filter({ typeCode })}
          options={types.map(t => ({ label: t.displayName, value: t.typeCode }))}/>
        <Select aria-label="难度" placeholder="全部难度" allowClear value={filters.difficulty}
          onChange={difficulty => filter({ difficulty })}
          options={Object.entries(difficulties).map(([value, label]) => ({ value, label }))}/>
        <Select aria-label="状态" placeholder="全部状态" allowClear value={filters.status}
          onChange={status => filter({ status })}
          options={Object.entries(questionStatuses).map(([value, { label }]) => ({ value, label }))}/>
      </Space>}/>
    {questions.isError ? <Failure error={questions.error} retry={() => questions.refetch()}/>
      : questions.isFetching || !questions.data ? <Loading/> : <>
        {!questions.data.items.length && <EmptyState description={filtered ? '没有匹配的试题' : '本课程还没有试题'}/>}
        {questions.data.items.map(item => <QuestionRow key={item.id} item={item}
          typeName={types.find(t => t.typeCode === item.typeCode)?.displayName ?? item.typeCode}
          preview={() => setAction({ kind: 'preview', id: item.id })}
          history={() => setAction({ kind: 'history', id: item.id })}
          edit={readOnly ? undefined : () => setAction({ kind: 'revise', id: item.id })}
          changeStatus={readOnly ? undefined : () => setAction({ kind: 'status', question: item })}/>)}
        {questions.data.total > pageSize && <Pagination className="pagination" current={filters.page}
          pageSize={pageSize} total={questions.data.total} showSizeChanger={false}
          onChange={page => setFilters({ ...filters, page })}/>}
      </>}
    {action?.kind === 'create' && <QuestionEditor courseId={courseId} types={types}
      initialType={filters.typeCode ?? 'SINGLE_CHOICE'} close={close} saved={() => saved('试题已保存')}/>}
    {action?.kind === 'rename' && <TypeNameEditor courseId={courseId} types={types} close={close}
      saved={() => saved('题型名称已更新')}/>}
    {action?.kind === 'preview' && <QuestionPreview userId={userId} courseId={courseId} id={action.id} types={types}
      close={close}/>}
    {action?.kind === 'history' && <QuestionHistory scope={{ userId, courseId, id: action.id }} types={types} close={close}/>}
    {action?.kind === 'revise' && <QuestionRevision userId={userId} courseId={courseId} id={action.id} types={types}
      close={close} saved={() => saved('试题新版本已保存')}/>}
    {action?.kind === 'status' && <QuestionStatusDialog courseId={courseId} question={action.question} close={close}
      refresh={() => { close(); refreshList(); }}
      saved={status => saved(status === 'AVAILABLE' ? '试题已启用' : '试题已停用')}/>}
  </section>;
}
