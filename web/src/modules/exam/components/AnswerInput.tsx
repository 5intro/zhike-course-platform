import { Checkbox, Input, Radio, Space } from 'antd';
import type { Answer, StudentQuestion } from '../model';

export function AnswerInput({ question, value, edit, disabled }: {
  question: StudentQuestion; value: Answer | null; edit: (answer: Answer | null) => void; disabled: boolean;
}) {
  if (question.type === 'SHORT_ANSWER') return <Input.TextArea aria-label="简答题答案" rows={6}
    maxLength={4000} showCount value={value?.text ?? ''} disabled={disabled} onChange={e => edit(e.target.value ? { text: e.target.value } : null)}/>;
  if (question.type === 'TRUE_FALSE') return <Radio.Group aria-label="判断题答案" value={value?.booleanValue} disabled={disabled}
    onChange={e => edit({ booleanValue: e.target.value })}><Radio value={true}>正确</Radio><Radio value={false}>错误</Radio></Radio.Group>;
  if (question.type === 'SINGLE_CHOICE') return <Radio.Group aria-label="单选题答案" disabled={disabled}
    value={value?.selectedOptionIds?.[0]} onChange={e => edit({ selectedOptionIds: [e.target.value] })}>
    {question.options.map(option => <Radio className="exam-question-option exam-pre-wrap" key={option.id} value={option.id}>{option.text}</Radio>)}
  </Radio.Group>;
  return <Checkbox.Group aria-label="多选题答案" disabled={disabled} value={value?.selectedOptionIds ?? []}
    onChange={selectedOptionIds => edit(selectedOptionIds.length ? { selectedOptionIds } : null)}>
    <Space direction="vertical">{question.options.map(option => <Checkbox className="exam-pre-wrap" key={option.id} value={option.id}>{option.text}</Checkbox>)}</Space>
  </Checkbox.Group>;
}
