import { Button, Table } from 'antd';
import { StatusTag } from '../../../shared/ui/Page';
import type { PageResult } from '../../../shared/http/client';
import { formatScore, showDate, submissionBadge, type Submission } from '../model';

export default function SubmissionHistory({ data, page, onPage, onSelect, teacher = false }: {
  data: PageResult<Submission>;
  page: number;
  onPage: (page: number) => void;
  onSelect: (id: string) => void;
  teacher?: boolean;
}) {
  return <Table<Submission> rowKey="id" dataSource={data.items} size="middle"
    locale={{ emptyText: '还没有评测记录' }} scroll={{ x: teacher ? 760 : 600 }}
    pagination={{ current: page, total: data.total, pageSize: data.pageSize, showSizeChanger: false, onChange: onPage }}
    columns={[
      ...(teacher ? [{ title: '学生', key: 'student', render: (_: unknown, item: Submission) => <div>{item.studentName}<div className="lab-course-name">{item.studentNo}</div></div> }] : []),
      { title: '提交时间', key: 'date', render: (_, item) => showDate(item.createdAt) },
      { title: '类型', key: 'type', render: (_, item) => item.kind === 'SAMPLE' ? '样例运行' : item.rejudgedFromId ? '正式重评' : '正式提交' },
      { title: '评测结果', key: 'status', render: (_, item) => <StatusTag {...submissionBadge(item)}/> },
      { title: '得分', key: 'score', render: (_, item) => formatScore(item.score) },
      { title: '操作', key: 'action', render: (_, item) => <Button type="link" onClick={() => onSelect(item.id)}>查看记录</Button> },
    ]}/>
}
