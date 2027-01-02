import { useState } from 'react';
import { Drawer } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { getPreview } from '../api';
import type { Detail, TypeName } from '../model';
import QuestionEditor from './QuestionEditor';

interface Props {
  userId: string;
  courseId: string;
  id: string;
  types: TypeName[];
  close: () => void;
  saved: () => void;
}

export default function QuestionRevision({ userId, courseId, id, types, close, saved }: Props) {
  const question = useQuery({
    queryKey: ['question-revision', userId, courseId, id],
    queryFn: ({ signal }) => getPreview(courseId, id, signal),
    staleTime: Infinity,
    gcTime: 0,
  });

  if (!question.data) {
    return <Drawer open width="min(600px, 100%)" title="编辑试题" onClose={close}>
      {question.isError ? <Failure error={question.error} retry={() => question.refetch()}/> : <Loading/>}
    </Drawer>;
  }

  return <RevisionForm initial={question.data} courseId={courseId} types={types} close={close} saved={saved}
    loadLatest={async () => {
      const refreshed = await question.refetch({ throwOnError: true });
      return refreshed.data;
    }}/>;
}

type FormProps = Pick<Props, 'courseId' | 'types' | 'close' | 'saved'> & {
  initial: Detail;
  loadLatest: () => Promise<Detail | undefined>;
};

function RevisionForm({ initial, loadLatest, ...props }: FormProps) {
  const [session, setSession] = useState({ current: initial, revision: 0 });
  const reload = async () => {
    const latest = await loadLatest();
    if (latest) setSession(previous => ({ current: latest, revision: previous.revision + 1 }));
  };

  return <QuestionEditor key={session.revision} current={session.current} reload={reload} {...props}/>;
}
