import { useState } from 'react';
import { App, Button, Card, Pagination, Select, Space, Tag } from 'antd';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { ListToolbar, PageHeader, StatusTag } from '../../../shared/ui/Page';
import { getCatalog, getQuestions, pageSize } from '../api';
import QuestionEditor from '../components/QuestionEditor';
import QuestionPreview from '../components/QuestionPreview';
import TypeNameEditor from '../components/TypeNameEditor';
import { difficulties, type Filters } from '../model';
import './question-bank.css';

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
  const [editor, setEditor] = useState<'create' | 'rename'>();
  const [preview, setPreview] = useState<string>();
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
  const filter = (changes: Partial<Filters>) => setFilters({ ...filters, ...changes, page: 1 });
  const close = () => setEditor(undefined);
  const saved = () => {
    close();
    if (editor === 'create') {
      filter({});
      void cache.invalidateQueries({ queryKey: listKey });
      message.success('试题已保存');
    } else {
      void cache.invalidateQueries({ queryKey: catalogKey });
      message.success('题型名称已更新');
    }
  };

  if (catalog.isPending) return <Loading/>;
  if (catalog.isError) return <Failure error={catalog.error} retry={() => catalog.refetch()}/>;
  const { types, courseTitle, readOnly } = catalog.data;
  const total = questions.data?.total;
  const filtered = filters.typeCode || filters.difficulty || filters.q;
  return <section className="question-bank">
    <Link className="back-link" to={`/courses/${courseId}`}>← 返回课程</Link>
    <PageHeader title="课程题库" eyebrow={courseTitle} count={total}
      status={readOnly && <StatusTag label="已归档 · 只读"/>}
      actions={!readOnly && <Space wrap>
        <Button onClick={() => setEditor('rename')}>修改题型名称</Button>
        <Button type="primary" onClick={() => setEditor('create')}>新建试题</Button>
      </Space>}/>
    <ListToolbar title={filtered ? '筛选结果' : '全部试题'} searchLabel="搜索题干"
      onSearch={q => filter({ q })} filters={<Space wrap>
        <Select aria-label="题型" placeholder="全部题型" allowClear value={filters.typeCode}
          onChange={typeCode => filter({ typeCode })}
          options={types.map(t => ({ label: t.displayName, value: t.typeCode }))}/>
        <Select aria-label="难度" placeholder="全部难度" allowClear value={filters.difficulty}
          onChange={difficulty => filter({ difficulty })}
          options={Object.entries(difficulties).map(([value, label]) => ({ value, label }))}/>
      </Space>}/>
    {questions.isError ? <Failure error={questions.error} retry={() => questions.refetch()}/>
      : questions.isFetching || !questions.data ? <Loading/> : <>
        {!questions.data.items.length && <EmptyState description={filtered ? '没有匹配的试题' : '本课程还没有试题'}/>}
        {questions.data.items.map(item => <Card key={item.id} size="small" className="question-row">
          <div>
            <Tag>{types.find(t => t.typeCode === item.typeCode)?.displayName}</Tag>
            <Tag>{difficulties[item.difficulty]}</Tag>
            <p>{item.stem}</p>
          </div>
          <Button onClick={() => setPreview(item.id)}>预览</Button>
        </Card>)}
        {questions.data.total > pageSize && <Pagination className="pagination" current={filters.page}
          pageSize={pageSize} total={questions.data.total} showSizeChanger={false}
          onChange={page => setFilters({ ...filters, page })}/>}
      </>}
    {editor === 'create' && <QuestionEditor courseId={courseId} types={types}
      initialType={filters.typeCode ?? 'SINGLE_CHOICE'} close={close} saved={saved}/>}
    {editor === 'rename' && <TypeNameEditor courseId={courseId} types={types} close={close} saved={saved}/>}
    {preview && <QuestionPreview userId={userId} courseId={courseId} id={preview} types={types}
      close={() => setPreview(undefined)}/>}
  </section>;
}
