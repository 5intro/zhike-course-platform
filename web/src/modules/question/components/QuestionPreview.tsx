import { Drawer } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { getPreview } from '../api';
import type { TypeName } from '../model';
import QuestionPreviewContent from './QuestionPreviewContent';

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
  return <Drawer open width="min(600px, 100%)" title="教师预览 · 当前版本" onClose={close}>
    {preview.isError ? <Failure error={preview.error} retry={() => preview.refetch()}/>
      : preview.isFetching || !item ? <Loading/> : <QuestionPreviewContent item={item} status={item.status} types={types}/>}
  </Drawer>;
}
