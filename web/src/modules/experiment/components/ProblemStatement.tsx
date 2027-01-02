import { Card, Empty, Space } from 'antd';
import { StatusTag } from '../../../shared/ui/Page';
import type { CaseInput, ExperimentDetail } from '../model';

export function SampleCase({ testCase, ordinal }: { testCase: CaseInput; ordinal: number }) {
  return <article className="lab-sample">
    <div className="lab-sample-title"><h3>{testCase.visibility === 'PUBLIC' ? '公开样例' : '隐藏用例'} {ordinal}</h3>
      {testCase.visibility === 'HIDDEN' && <StatusTag label="仅教师可见"/>}
    </div>
    <div className="lab-io-grid">
      <div><div className="lab-field-caption">输入</div><pre>{testCase.stdin || '（空）'}</pre></div>
      <div><div className="lab-field-caption">期望输出</div><pre>{testCase.expectedOutput || '（空）'}</pre></div>
    </div>
  </article>;
}

export default function ProblemStatement({ experiment, teacher }: { experiment: ExperimentDetail; teacher: boolean }) {
  const cases = teacher ? experiment.cases : experiment.cases.filter(item => item.visibility === 'PUBLIC');
  return <Space direction="vertical" size="middle" className="lab-stack">
    <Card title="实验题目">
      <div className="lab-prose">{experiment.description}</div>
      <h3>输入说明</h3><div className="lab-prose">{experiment.inputDescription}</div>
      <h3>输出说明</h3><div className="lab-prose">{experiment.outputDescription}</div>
    </Card>
    <Card title={teacher ? '用例预览' : '公开样例'}>
      {cases.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={teacher ? '尚未配置用例' : '该实验暂无公开样例'}/>
        : cases.map((item, index) => <SampleCase key={item.id} testCase={item} ordinal={index + 1}/>)}
    </Card>
  </Space>;
}
