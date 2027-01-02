import { useRef, useState } from 'react';
import { Alert, Button, Modal } from 'antd';
import { useBlocker } from 'react-router-dom';

interface Props {
  count: number;
  canSave: boolean;
  busy: boolean;
  flush: () => Promise<boolean>;
}

export function UnsavedExamAnswers({ count, canSave, busy, flush }: Props) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    count > 0 && currentLocation.pathname !== nextLocation.pathname);
  const latest = useRef(blocker);
  latest.current = blocker;
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  if (blocker.state !== 'blocked') return null;

  const continueExam = () => {
    if (savingRef.current) return;
    setFailed(false);
    blocker.reset();
  };
  const saveAndLeave = async () => {
    if (savingRef.current) return;
    const target = blocker.location.key;
    savingRef.current = true;
    setSaving(true);
    setFailed(false);
    try {
      if (!(await flush())) {
        setFailed(true);
        return;
      }
      const now = latest.current;
      if (now.state === 'blocked' && now.location.key === target) now.proceed();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return <Modal open title="离开考试页面？" onCancel={continueExam}
    closable={!saving} keyboard={!saving} maskClosable={false}
    footer={[
      <Button key="continue" disabled={saving} onClick={continueExam}>继续答题</Button>,
      <Button key="discard" danger={count > 0} disabled={saving || busy}
        onClick={() => { if (!savingRef.current) blocker.proceed(); }}>
        {count > 0 ? '放弃未保存修改并离开' : '离开考试'}
      </Button>,
      count > 0 && <Button key="save" type="primary" loading={saving} disabled={!canSave}
        onClick={() => void saveAndLeave()}>保存后离开</Button>,
    ]}>
    <p>{count > 0 ? `还有 ${count} 道题的修改未保存，离开页面会丢失未保存内容。` : '当前没有待保存的修改。'}</p>
    <p>离开页面后考试仍继续计时。</p>
    {failed && <Alert type="warning" showIcon message="未能保存全部修改，请继续答题并检查保存状态。"/>}
  </Modal>;
}
