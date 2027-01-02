import { Alert, Button, Card, Descriptions, Popconfirm, Space } from 'antd';
import { Failure } from '../../../shared/ui/Feedback';
import { showTime, type Draft } from '../model';

interface Props {
  latest?: Draft;
  error: unknown;
  loading: boolean;
  reload: () => void;
  resolve: (latest: Draft, keepInput: boolean) => void;
}

export function DraftConflict({ latest, error, loading, reload, resolve }: Props) {
  return <Card title="核对服务端草稿">
    <Space direction="vertical" style={{ display: 'flex' }}>
      <Alert type="warning" showIcon message="草稿输入已保留。读取并核对服务端题面后，可继续编辑或发布。"/>
      {error ? <Failure error={error}/> : null}
      <div><Button loading={loading} onClick={reload}>{latest ? '再次读取' : '读取最新草稿'}</Button></div>
      {latest && <>
        <Descriptions size="small" column={1} items={[
          { key: 'version', label: '草稿版本', children: latest.draft.versionNo },
          { key: 'published', label: '已发布版本', children: latest.publishedVersion ?? '尚未发布' },
          { key: 'title', label: '标题', children: latest.draft.title },
          { key: 'reason', label: '修订原因', children: latest.draft.reason || '初始版本' },
          { key: 'opens', label: '开放时间', children: showTime(latest.draft.opensAt) },
          { key: 'due', label: '截止时间', children: showTime(latest.draft.dueAt) },
          { key: 'classes', label: '目标班级编号', children: latest.classIds.join('、') || '无' },
          { key: 'knowledge', label: '知识点编号', children: latest.knowledgeIds.join('、') || '无' },
          { key: 'body', label: '作业要求', children: <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {latest.draft.requirements}
          </span> },
        ]}/>
        {latest.canEdit && latest.publishedVersion != null && <Alert type="info" message="班级及开放、截止时间将采用已发布设置。"/>}
        <Space wrap>
          <Button type="primary" disabled={loading || !!error} onClick={() => resolve(latest, true)}>
            {latest.canEdit ? '保留输入并继续' : '保留输入并转为只读'}
          </Button>
          <Popconfirm title="清除当前未保存的输入并载入服务端内容？" onConfirm={() => resolve(latest, false)}>
            <Button disabled={loading || !!error}>载入服务端内容</Button>
          </Popconfirm>
        </Space>
      </>}
    </Space>
  </Card>;
}
