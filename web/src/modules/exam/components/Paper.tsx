import { Card, Space, Typography } from 'antd';
import { answerText, questionTypes, type PaperQuestion, type ScoredQuestion, type StudentQuestion } from '../model';

export function QuestionStem({ question }: { question: StudentQuestion }) {
  return <><Space wrap size={8} className="exam-question-meta">
    <span>{questionTypes[question.type]}</span><span>{question.points} 分</span>
  </Space><Typography.Paragraph className="exam-pre-wrap">{question.stem}</Typography.Paragraph></>;
}

export function PaperPreview({ paper }: { paper: PaperQuestion[] }) {
  return <div className="exam-stack">{paper.map((question, index) => <Card key={question.id} title={`第 ${index + 1} 题`}>
    <QuestionStem question={question}/>
    {question.options.length > 0 && <ol type="A">{question.options.map(option =>
      <li key={option.id}><span className="exam-pre-wrap">{option.text}</span></li>)}</ol>}
    {question.answerKey && <Typography.Paragraph>参考答案：{answerText(question.answerKey, question)}</Typography.Paragraph>}
    {question.explanation && <Typography.Paragraph className="exam-pre-wrap">解析：{question.explanation}</Typography.Paragraph>}
  </Card>)}</div>;
}

export function ScoredAnswer({ row }: { row: ScoredQuestion }) {
  return <>
    <QuestionStem question={row.question}/>
    <Typography.Paragraph className="exam-pre-wrap">作答：{answerText(row.answer, row.question)}</Typography.Paragraph>
    <Typography.Paragraph>得分：{row.score ?? '待评分'}</Typography.Paragraph>
    {row.question.answerKey && <Typography.Paragraph className="exam-pre-wrap">参考答案：{answerText(row.question.answerKey, row.question)}</Typography.Paragraph>}
    {row.question.explanation && <Typography.Paragraph className="exam-pre-wrap">解析：{row.question.explanation}</Typography.Paragraph>}
  </>;
}
