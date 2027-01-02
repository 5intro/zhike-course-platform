import { CodeOutlined, PlayCircleOutlined, SendOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Popconfirm, Space, Statistic, Tabs } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { labApi, labKeys } from '../api';
import {
  formatScore, inProgress, pollHistory, pollSubmission, requestFor, showDate, SOURCE_LIMIT, utf8Size,
  type ActionRequest, type ExperimentDetail, type SubmissionKind,
} from '../model';
import ProblemStatement from './ProblemStatement';
import SubmissionHistory from './SubmissionHistory';
import SubmissionResult from './SubmissionResult';
import CodeEditor from './CodeEditor';

export default function StudentWorkspace({ userId, experiment }: { userId: string; experiment: ExperimentDetail }) {
  const { id, experimentVersionId } = experiment;
  const { message, modal } = App.useApp();
  const cache = useQueryClient();
  const [search, setSearch] = useSearchParams();
  const rawId = search.get('submission');
  const selectedId = rawId && /^[1-9][0-9]{0,18}$/.test(rawId) ? rawId : null;
  const [source, setSource] = useState('');
  const [resultTab, setResultTab] = useState(selectedId ? 'result' : 'history');
  const [page, setPage] = useState(1);
  const [sourceError, setSourceError] = useState<string>();
  const pending = useRef(false);
  const requests = useRef<Partial<Record<SubmissionKind, ActionRequest>>>({});
  const observedTerminals = useRef(new Set<string>());
  const sourceBytes = utf8Size(source);
  const publicCases = experiment.cases.some(item => item.visibility === 'PUBLIC');

  const history = useQuery({
    queryKey: labKeys.history(userId, id, false, page),
    queryFn: ({ signal }) => labApi.history(id, false, page, signal),
    refetchInterval: query => query.state.status === 'error' ? false : pollHistory(query.state.data?.items),
  });
  const latestFormal = useQuery({
    queryKey: labKeys.latestFormal(userId, id),
    queryFn: ({ signal }) => labApi.latestFormal(id, signal),
    refetchInterval: query => query.state.status === 'error' ? false : pollSubmission(query.state.data?.items[0]),
  });
  const submission = useQuery({
    queryKey: labKeys.submission(userId, id, selectedId),
    enabled: Boolean(selectedId),
    queryFn: ({ signal }) => labApi.submission(selectedId!, signal),
    refetchInterval: query => query.state.status === 'error' || query.state.data?.experimentId !== id
      ? false : pollSubmission(query.state.data),
  });
  const matchedSubmission = submission.data?.experimentId === id ? submission.data : undefined;
  const currentResult = matchedSubmission ?? history.data?.items.find(item => item.id === selectedId);
  const newestFormal = latestFormal.data?.items[0];
  const hasActive = Boolean(currentResult && inProgress(currentResult.status))
    || Boolean(history.data?.items.some(item => inProgress(item.status)))
    || Boolean(latestFormal.data?.items.some(item => inProgress(item.status)));

  useEffect(() => {
    const newlyTerminal = [matchedSubmission, newestFormal].filter(record => {
      if (!record || inProgress(record.status) || observedTerminals.current.has(record.id)) return false;
      observedTerminals.current.add(record.id);
      return true;
    });
    if (newlyTerminal.length === 0) return;
    void cache.invalidateQueries({ queryKey: labKeys.histories(userId, id) });
    if (newlyTerminal.some(record => record?.kind === 'FORMAL')) {
      void cache.invalidateQueries({ queryKey: labKeys.detail(userId, id), exact: true });
      void cache.invalidateQueries({ queryKey: [...labKeys.all(userId), 'list'] });
    }
  }, [cache, id, matchedSubmission, newestFormal, userId]);

  function openSubmission(submissionId: string) {
    setSearch(previous => {
      const next = new URLSearchParams(previous);
      next.set('submission', submissionId);
      return next;
    }, { replace: true });
    setResultTab('result');
  }
  const submit = useMutation({
    mutationFn: ({ kind, code, versionId }: { kind: SubmissionKind; code: string; versionId: string }) => {
      const request = requestFor(requests.current[kind], { kind, versionId, code });
      requests.current[kind] = request;
      return labApi.submit(id, kind, versionId, code, request.key);
    },
    onSettled: () => { pending.current = false; },
  });

  const canSubmit = experiment.acceptingSubmissions && experiment.judgeAvailable && !hasActive;
  function handleSubmit(kind: SubmissionKind) {
    if (pending.current || !canSubmit) return;
    if (!source.trim() || sourceBytes > SOURCE_LIMIT) {
      setSourceError(!source.trim() ? '请先编写 C 源码。' : '源码超过 64 KiB，请缩短后再提交。');
      return;
    }
    setSourceError(undefined);
    pending.current = true;
    submit.mutate({ kind, code: source, versionId: experimentVersionId }, {
      onSuccess: record => {
        delete requests.current[kind];
        cache.setQueryData(labKeys.submission(userId, id, record.id), record);
        setPage(1);
        openSubmission(record.id);
        message.success(kind === 'SAMPLE' ? '样例运行已入队' : '正式提交已入队');
        void cache.invalidateQueries({ queryKey: labKeys.histories(userId, id) });
      },
    });
  }

  const handleRestore = (code: string) => {
    const load = () => { setSource(code); setSourceError(undefined); message.success('已载入该次提交的源码'); };
    if (!source || source === code) load();
    else modal.confirm({ title: '覆盖编辑器中的内容？', content: '载入历史源码会替换编辑器中现有的内容。', okText: '载入源码', onOk: load });
  };

  return <>
    <div className="lab-metrics">
      <Card><Statistic title="最高有效成绩" value={formatScore(experiment.highestScore)}/></Card>
      <Card><Statistic title="最近正式评测" loading={latestFormal.isPending}
        value={latestFormal.isError ? '读取失败' : formatScore(latestFormal.data?.items[0]?.score ?? null)}/></Card>
      <Card><Statistic title="截止时间（北京时间）" value={showDate(experiment.closesAt)}/></Card>
    </div>
    <div className="lab-workspace">
      <ProblemStatement experiment={experiment} teacher={false}/>
      <Card title={<Space><CodeOutlined/>代码编辑器</Space>} extra={<span className="lab-editor-language">C17</span>}>
        {!experiment.acceptingSubmissions && <Alert type="info" showIcon className="lab-alert-gap"
          message="当前不在提交时间内，可以查阅题目和已有评测记录。"/>}
        {experiment.acceptingSubmissions && !experiment.judgeAvailable && <Alert type="warning" showIcon className="lab-alert-gap"
          message="评测服务暂不可用。请保留当前代码并稍后刷新实验状态。"/>}
        {hasActive && <Alert type="info" showIcon className="lab-alert-gap" message="已有评测正在处理，结束后可以再次提交。"/>}
        <CodeEditor source={source} byteSize={sourceBytes} error={sourceError}
          onChange={code => { setSource(code); setSourceError(undefined); }}/>
        {submit.isError && <div className="lab-alert-gap"><Failure error={submit.error}
          retry={() => cache.invalidateQueries({ queryKey: labKeys.detail(userId, id), exact: true })}/></div>}
        <Space className="lab-editor-actions" wrap>
          <Button icon={<PlayCircleOutlined/>} disabled={!canSubmit || !publicCases || submit.isPending}
            loading={submit.isPending && submit.variables?.kind === 'SAMPLE'} onClick={() => handleSubmit('SAMPLE')}>运行样例</Button>
          <Popconfirm title="提交本次代码参加正式评测？" description="结果将写入你的正式提交历史，最高有效分计为实验成绩。"
            okText="确认提交" cancelText="继续编辑" onConfirm={() => handleSubmit('FORMAL')}>
            <Button type="primary" icon={<SendOutlined/>} disabled={!canSubmit || submit.isPending}
              loading={submit.isPending && submit.variables?.kind === 'FORMAL'}>正式提交</Button>
          </Popconfirm>
        </Space>
      </Card>
    </div>
    <Card className="lab-results">
      <Tabs activeKey={resultTab} onChange={setResultTab} items={[
        { key: 'history', label: '提交历史', children: history.isPending ? <Loading/>
          : history.isError ? <Failure error={history.error} retry={() => history.refetch()}/>
          : <SubmissionHistory data={history.data} page={page} onPage={setPage} onSelect={openSubmission}/> },
        { key: 'result', label: '评测详情', children: !selectedId ? <EmptyState description="从提交历史选择一条记录"/>
          : submission.isPending ? <Loading/> : submission.isError
            ? <Failure error={submission.error} retry={() => submission.refetch()}/>
            : matchedSubmission ? <SubmissionResult submission={matchedSubmission} onRestore={handleRestore}/>
            : <Alert showIcon type="warning" message="这条记录不属于当前实验。"/> },
      ]}/>
    </Card>
  </>;
}
