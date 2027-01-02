import { Alert, Modal } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { errorText } from '../../../shared/http/client';
import { changeQuestionStatus, isQuestionStateConflict } from '../api';
import { questionStatusAction, type Summary, type PublishedQuestionStatus } from '../model';

interface Props {
  courseId: string;
  question: Summary;
  close: () => void;
  refresh: () => void;
  saved: (status: PublishedQuestionStatus) => void;
}

export default function QuestionStatusDialog({ courseId, question, close, refresh, saved }: Props) {
  const { label, target } = questionStatusAction(question.status);
  const write = useMutation({
    mutationFn: () => changeQuestionStatus(courseId, question, target),
    onSuccess: () => saved(target),
  });
  const stale = isQuestionStateConflict(write.error);
  const disable = target === 'DISABLED';
  return <Modal open title={`${label}试题`} onCancel={close}
    onOk={() => stale ? refresh() : write.mutate()}
    okText={stale ? '刷新题库' : `确认${label}`} okButtonProps={{ danger: disable && !stale }}
    cancelText="取消" cancelButtonProps={{ disabled: write.isPending }}
    confirmLoading={write.isPending} closable={!write.isPending} keyboard={!write.isPending} maskClosable={!write.isPending}>
    <p className="question-status-stem">{question.stem}</p>
    <p>{disable ? '停用后，教师将无法将此题加入新试卷。已发布的试卷继续使用原试题。'
      : '启用后，教师可在本课程组卷时选择此题的当前版本。'}</p>
    {write.isError && <Alert type={stale ? 'warning' : 'error'} showIcon message={errorText(write.error)}
      description={stale ? '请刷新题库，核对当前版本和状态后再操作。' : undefined}/>}
  </Modal>;
}
