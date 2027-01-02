import { Alert, Button, Card, Descriptions, Space, Table } from 'antd';
import { StatusTag } from '../../../shared/ui/Page';
import { formatScore, inProgress, showDate, submissionBadge, verdictLabels, type CaseResult, type Submission } from '../model';

export default function SubmissionResult({ submission, onRestore }: {
  submission: Submission;
  onRestore?: (code: string) => void;
}) {
  const sample = submission.kind === 'SAMPLE';
  const code = submission.sourceCode;
  return <Space direction="vertical" size="middle" className="lab-stack">
    <Card title={sample ? '样例运行结果' : '正式评测结果'} extra={<StatusTag {...submissionBadge(submission)}/>}>
      {inProgress(submission.status) && <Alert type={submission.statusMessage ? 'warning' : 'info'} showIcon
        message={submission.statusMessage || '评测状态将自动更新'} className="lab-alert-gap"/>}
      {submission.status === 'INFRA_FAILED' && <Alert type="warning" showIcon
        message="评测基础设施发生故障，本次记录不计入成绩。"
        description={submission.statusMessage} className="lab-alert-gap"/>}
      <Descriptions size="small" column={{ xs: 1, sm: 2 }} items={[
        { key: 'score', label: '本次得分', children: sample ? '样例运行不计分' : formatScore(submission.score) },
        { key: 'submitted', label: '提交时间', children: showDate(submission.createdAt) },
        { key: 'runtime', label: '运行耗时', children: submission.runTimeMs === null ? '—' : `${submission.runTimeMs} ms` },
        { key: 'memory', label: '峰值内存', children: submission.peakMemoryKiB === null ? '—' : `${submission.peakMemoryKiB} KiB` },
        { key: 'version', label: '实验版本', children: submission.experimentVersionId },
        { key: 'finished', label: '结束时间', children: showDate(submission.finishedAt) },
      ]}/>
      {submission.rejudgedFromId && <p className="lab-prose">重评原记录 #{submission.rejudgedFromId} · {submission.rejudgeReason}</p>}
    </Card>
    {submission.compileMessage && <Card title="编译诊断"><pre className="lab-output">{submission.compileMessage}</pre></Card>}
    {submission.caseResults.length > 0 && <Card title={sample ? '公开样例明细' : '正式用例明细'}>
      <Table<CaseResult> size="small" rowKey="caseId" dataSource={submission.caseResults} pagination={false} scroll={{ x: 470 }}
        columns={[
          { title: '用例', key: 'case', render: (_, item) => item.caseNumber },
          { title: '结果', key: 'status', render: (_, item) => <StatusTag {...verdictLabels[item.verdict]}/> },
          { title: '耗时', key: 'runtime', render: (_, item) => item.runTimeMs === null ? '—' : `${item.runTimeMs} ms` },
          { title: '峰值内存', key: 'memory', render: (_, item) => item.peakMemoryKiB === null ? '—' : `${item.peakMemoryKiB} KiB` },
        ]}
        expandable={sample ? {
          rowExpandable: item => item.stdout !== null || item.stderr !== null,
          expandedRowRender: item => <div className="lab-io-grid">
            {item.stdout !== null && <div><h4>标准输出</h4><pre className="lab-output">{item.stdout || '（空）'}</pre></div>}
            {item.stderr !== null && <div><h4>标准错误</h4><pre className="lab-output">{item.stderr || '（空）'}</pre></div>}
          </div>,
        } : undefined}/>
    </Card>}
    {code != null && <Card title="本次评测源码" extra={onRestore && <Button onClick={() => onRestore(code)}>载入编辑器</Button>}>
      <pre className="lab-output lab-source">{code}</pre>
    </Card>}
  </Space>;
}
