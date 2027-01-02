import { Alert, Button, Card, Descriptions } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { labApi, labKeys } from '../api';
import { showDate, type Submission } from '../model';
import { SampleCase } from './ProblemStatement';

function FrozenVersion({ userId, submission }: { userId: string; submission: Submission }) {
  const query = useQuery({
    queryKey: labKeys.frozenVersion(userId, submission.experimentId, submission.id),
    queryFn: ({ signal }) => labApi.frozenVersion(submission.id, signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  if (query.isPending) return <Loading/>;
  if (query.isError) return <Failure error={query.error} retry={() => query.refetch()}/>;
  const version = query.data;
  if (version.submissionId !== submission.id || version.experimentId !== submission.experimentId
    || version.experimentVersionId !== submission.experimentVersionId || version.kind !== submission.kind) {
    return <Alert type="error" showIcon message="返回的版本与此提交不一致，请重新打开记录。"/>;
  }
  return <>
    <Descriptions size="small" column={{ xs: 1, sm: 2 }} items={[
      { key: 'version', label: '冻结版本', children: `第 ${version.versionNo} 版（#${version.experimentVersionId}）` },
      { key: 'published', label: '发布时间', children: showDate(version.publishedAt) },
      { key: 'opens', label: '开放时间', children: showDate(version.opensAt) },
      { key: 'closes', label: '截止时间', children: showDate(version.closesAt) },
      { key: 'time', label: '时间限制', children: `${version.timeLimitMs} ms` },
      { key: 'memory', label: '内存限制', children: `${version.memoryLimitMiB} MiB` },
      { key: 'comparator', label: '比较规则', children: version.comparatorVersion },
    ]}/>
    <h3 className="lab-section-title">{version.title}</h3>
    <div className="lab-prose">{version.description}</div>
    <h3 className="lab-section-title">输入说明</h3>
    <div className="lab-prose">{version.inputDescription}</div>
    <h3 className="lab-section-title">输出说明</h3>
    <div className="lab-prose">{version.outputDescription}</div>
    <h3 className="lab-section-title">本次提交使用的用例</h3>
    {version.cases.map(item => <SampleCase key={item.id} testCase={item} ordinal={item.caseNumber}/>)}
  </>;
}

export default function FrozenVersionReview({ userId, submission }: { userId: string; submission: Submission }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return <Card title="本次判分依据" className="lab-results"
    extra={<Button aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
      {expanded ? '收起冻结版本' : '查看冻结版本'}
    </Button>}>
    <div id={id}>{expanded ? <FrozenVersion userId={userId} submission={submission}/>
      : '查看这条记录使用的题目、限额和用例。'}</div>
  </Card>;
}
