import { Drawer, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { StatusTag } from '../../../shared/ui/Page';
import { getPreview } from '../api';
import { answerLabel, difficulties, questionStatuses, type TypeName } from '../model';

interface Props {
  userId: string;
  courseId: string;
  id: string;
  types: TypeName[];
  close: () => void;
}

export default function QuestionPreview({ userId, courseId, id, types, close }: Props) {
  const preview = useQuery({
    queryKey: ['question-preview', userId, courseId, id],
    queryFn: ({ signal }) => getPreview(courseId, id, signal),
    staleTime: 0,
    gcTime: 0,
  });
  const item = preview.data;
  return <Drawer open width="min(600px, 100%)" title="教师预览" onClose={close}>
    {preview.isError ? <Failure error={preview.error} retry={() => preview.refetch()}/>
      : preview.isFetching || !item ? <Loading/> : <article className="question-preview">
        <Tag>{types.find(t => t.typeCode === item.typeCode)?.displayName}</Tag>
        <Tag>{difficulties[item.difficulty]}</Tag>
        <StatusTag {...questionStatuses[item.status]}/>
        <span className="muted">第 {item.version} 版</span>
        <h2>题干</h2>
        <p>{item.stem}</p>
        {item.content.options?.map(option => <p key={option.id}>{option.id}．{option.text}</p>)}
        <h2>{item.typeCode === 'SHORT_ANSWER' ? '参考答案' : '正确答案'}</h2>
        <p>{answerLabel(item.content.answer)}</p>
        {item.explanation && <><h2>解析</h2><p>{item.explanation}</p></>}
      </article>}
  </Drawer>;
}
