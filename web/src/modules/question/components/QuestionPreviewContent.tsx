import { Tag } from 'antd';
import { StatusTag } from '../../../shared/ui/Page';
import { answerLabel, difficulties, questionStatuses, type QuestionStatus, type QuestionVersion, type TypeName } from '../model';

export default function QuestionPreviewContent({ item, status, types }: {
  item: QuestionVersion;
  status?: QuestionStatus;
  types: TypeName[];
}) {
  return <article className="question-preview">
    <Tag>{types.find(t => t.typeCode === item.typeCode)?.displayName ?? item.typeCode}</Tag>
    <Tag>{difficulties[item.difficulty]}</Tag>
    {status && <StatusTag {...questionStatuses[status]}/>}
    <span className="muted">第 {item.version} 版</span>
    <h2>题干</h2>
    <p>{item.stem}</p>
    {item.content.options?.map(option => <p key={option.id}>{option.id}．{option.text}</p>)}
    <h2>{item.typeCode === 'SHORT_ANSWER' ? '参考答案' : '正确答案'}</h2>
    <p>{answerLabel(item.content.answer)}</p>
    {item.explanation && <><h2>解析</h2><p>{item.explanation}</p></>}
  </article>;
}
