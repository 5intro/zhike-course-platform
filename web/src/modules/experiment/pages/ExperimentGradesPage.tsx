import { Button, Card, Table, Tabs } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader } from '../../../shared/ui/Page';
import { labApi, labKeys } from '../api';
import GradeReview from '../components/GradeReview';
import { GradeStatus } from '../components/GradeStatus';
import SubmissionHistory from '../components/SubmissionHistory';
import { formatScore, pollHistory, type ExperimentDetail, type Grade } from '../model';
import '../experiment.css';

function Grades({ userId, experiment }: { userId: string; experiment: ExperimentDetail }) {
  const id = experiment.id;
  const cache = useQueryClient();
  const [gradePage, setGradePage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [tab, setTab] = useState('grades');
  const [student, setStudent] = useState<{ id: string; name: string }>();
  const [selectedId, setSelectedId] = useState<string>();
  const wasProcessing = useRef(false);
  const grades = useQuery({
    queryKey: labKeys.grades(userId, id, gradePage),
    queryFn: ({ signal }) => labApi.grades(id, gradePage, signal),
  });
  const history = useQuery({
    queryKey: labKeys.history(userId, id, true, historyPage, student?.id),
    enabled: tab === 'history' || Boolean(selectedId),
    queryFn: ({ signal }) => labApi.history(id, true, historyPage, signal, student?.id),
    refetchInterval: query => query.state.status === 'error' ? false : pollHistory(query.state.data?.items),
  });
  const historyProcessing = pollHistory(history.data?.items) !== false;
  useEffect(() => {
    if (!history.data) return;
    if (wasProcessing.current && !historyProcessing) {
      void cache.invalidateQueries({ queryKey: labKeys.gradePages(userId, id) });
    }
    wasProcessing.current = historyProcessing;
  }, [cache, history.data, historyProcessing, id, userId]);

  function showHistory(grade?: Grade) {
    setStudent(grade ? { id: grade.studentId, name: grade.studentName } : undefined);
    setHistoryPage(1);
    setTab('history');
  }

  return <>
    <PageHeader title="实验成绩" description={experiment.title}
      actions={<Button loading={grades.isFetching || history.isFetching} onClick={() => {
        void cache.invalidateQueries({ queryKey: labKeys.gradePages(userId, id) });
        void cache.invalidateQueries({ queryKey: labKeys.histories(userId, id) });
      }}>刷新成绩</Button>}/>
    <Card>
      <Tabs activeKey={tab} onChange={setTab} items={[
        { key: 'grades', label: '成绩汇总', children: grades.isPending ? <Loading/>
          : grades.isError ? <Failure error={grades.error} retry={() => grades.refetch()}/>
          : <Table<Grade> rowKey="studentId" dataSource={grades.data.items}
            locale={{ emptyText: '当前版本没有应评学生' }} scroll={{ x: 680 }}
            pagination={{ current: gradePage, total: grades.data.total, pageSize: grades.data.pageSize, showSizeChanger: false, onChange: setGradePage }}
            columns={[
              { title: '学生', dataIndex: 'studentName' },
              { title: '学号', dataIndex: 'studentNo' },
              { title: '最高有效成绩', key: 'highest', render: (_, item) => formatScore(item.highestScore) },
              { title: '最近正式得分', key: 'latest', render: (_, item) => formatScore(item.latestScore) },
              { title: '正式记录数', dataIndex: 'submissionCount' },
              {
                title: '成绩状态', key: 'gradeStatus',
                render: (_, { highestScore, latestScore, submissionCount }) => (
                  <GradeStatus highestScore={highestScore} latestScore={latestScore} submissionCount={submissionCount} />
                ),
              },
              { title: '操作', key: 'detail', render: (_, item) => <Button type="link" onClick={() => showHistory(item)}>查看提交</Button> },
            ]}/> },
        { key: 'history', label: '评测记录', children: <>
          {student && <div className="lab-history-filter"><strong>{student.name}的评测记录</strong>
            <Button size="small" onClick={() => showHistory()}>查看全部学生</Button></div>}
          {history.isPending ? <Loading/> : history.isError ? <Failure error={history.error} retry={() => history.refetch()}/>
            : <SubmissionHistory teacher data={history.data} page={historyPage} onPage={setHistoryPage} onSelect={setSelectedId}/>}
        </> },
      ]}/>
    </Card>
    {selectedId && <GradeReview key={selectedId} userId={userId} experiment={experiment}
      selectedId={selectedId} onSelect={setSelectedId} onClose={() => setSelectedId(undefined)}/>}
  </>;
}

export default function ExperimentGradesPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const query = useQuery({
    queryKey: labKeys.detail(userId, id),
    queryFn: ({ signal }) => labApi.detail(id, signal),
  });
  return <>
    <Link className="back-link" to={`/experiments/${id}`}>← 返回实验</Link>
    {query.isPending ? <Loading/> : query.isError ? <Failure error={query.error} retry={() => query.refetch()}/>
      : <Grades key={`${userId}:${id}`} userId={userId} experiment={query.data}/>}
  </>;
}
