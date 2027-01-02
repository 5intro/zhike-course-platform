import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Drawer, List, Pagination, Space, Tag } from 'antd';
import { EmptyState, Failure, Loading } from '../../../shared/ui/Feedback';
import { historyPageQuery, historyVersionQuery, pageSize, type HistoryScope } from '../api';
import { difficulties, type TypeName } from '../model';
import QuestionPreviewContent from './QuestionPreviewContent';

const revisionDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short',
});

export default function QuestionHistory({ scope, types, close }: {
  scope: HistoryScope;
  types: TypeName[];
  close: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [paging, setPaging] = useState<{ page: number; beforeVersion?: number }>({ page: 1 });
  const [version, selectVersion] = useState<number>();
  const title = useRef<HTMLSpanElement>(null);
  const history = useQuery(historyPageQuery(scope, paging.page, paging.beforeVersion));
  const label = version === undefined ? '历史版本' : `第 ${version} 版 · 历史只读预览`;

  function focusTitle() {
    title.current?.focus();
  }

  function openVersion(next?: number) {
    selectVersion(next);
    focusTitle();
  }

  return <Drawer open={open} width="min(600px, 100%)" title={<span ref={title} tabIndex={-1}>{label}</span>}
    onClose={() => setOpen(false)} afterOpenChange={visible => { if (!visible) close(); }}>
    {open && (version !== undefined ? <>
      <Button className="question-history-back" onClick={() => openVersion()}>返回历史版本</Button>
      <HistoryPreview key={version} scope={scope} version={version} types={types} focusTitle={focusTitle}/>
    </> : history.isFetching || history.isPending || history.isPaused ? <Loading/>
      : history.isError ? <Failure error={history.error} retry={() => {
        focusTitle();
        void history.refetch();
      }}/>
      : <>
        {history.data.items.length === 0 ? <EmptyState description="暂无历史版本"/> : <List dataSource={history.data.items} rowKey={item => item.version} renderItem={item => <List.Item>
          <div className="question-history-row">
            <Space size={[8, 4]} wrap>
              <strong>第 {item.version} 版</strong>
              <Tag>{difficulties[item.difficulty]}</Tag>
              <time dateTime={item.createdAt}>{revisionDate.format(new Date(item.createdAt))}</time>
            </Space>
            <Button aria-label={`预览历史第 ${item.version} 版`} onClick={() => openVersion(item.version)}>
              只读预览
            </Button>
          </div>
        </List.Item>}/>}
        {history.data.total > pageSize && <Pagination className="question-history-pagination"
          current={paging.page} pageSize={pageSize} total={Math.min(history.data.total, 10000 * pageSize)}
          showSizeChanger={false} responsive onChange={page => {
            setPaging({ page, beforeVersion: history.data.beforeVersion });
            focusTitle();
          }}/>}
      </>)}
  </Drawer>;
}

function HistoryPreview({ scope, version, types, focusTitle }: {
  scope: HistoryScope;
  version: number;
  types: TypeName[];
  focusTitle: () => void;
}) {
  const preview = useQuery(historyVersionQuery(scope, version));
  if (preview.isFetching || preview.isPending || preview.isPaused) return <Loading/>;
  if (preview.isError) return <Failure error={preview.error} retry={() => {
    focusTitle();
    void preview.refetch();
  }}/>;
  return <QuestionPreviewContent item={preview.data} types={types}/>;
}
