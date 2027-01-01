import { List, Pagination, Space } from 'antd';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { api, type PageResult } from '../../../shared/http/client';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import { assignmentPath, assignmentStatus, showTime, type Summary } from '../model';

const size = 20;

export default function AssignmentListPage() {
  const { courseId = '' } = useParams();
  return <AssignmentList key={courseId} courseId={courseId}/>;
}

function AssignmentList({ courseId }: { courseId: string }) {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const path = assignmentPath(courseId);
  const list = useQuery({
    queryKey: ['assignments', user?.id, courseId, page],
    queryFn: ({ signal }) => api<PageResult<Summary>>(`${path}?page=${page}&pageSize=${size}`, { signal }),
  });
  return <>
    <Link to={`/courses/${courseId}`} className="back-link">← 返回课程</Link>
    <PageHeader title="课程作业" count={list.data?.total} actions={user?.role === 'TEACHER' &&
      <Link to={`${path}/new`}>新建作业</Link>}/>
    {list.isPending ? <Loading/> : list.isError ? <Failure error={list.error} retry={() => list.refetch()}/> : <>
      <List dataSource={list.data.items} locale={{ emptyText: <EmptyState description="暂无可查看的作业"/> }}
        renderItem={item => <List.Item>
          <List.Item.Meta title={<Link to={`${path}/${item.id}`}>{item.title}</Link>}
            description={<Space wrap><StatusTag {...assignmentStatus[item.status]}/><span>截止 {showTime(item.dueAt)}</span></Space>}/>
        </List.Item>}/>
      {list.data.total > size && <Pagination current={page} total={list.data.total} pageSize={size}
        showSizeChanger={false} onChange={setPage}/>}
    </>}
  </>;
}
