import { Button, Card, Space, Tag } from 'antd';
import { StatusTag } from '../../../shared/ui/Page';
import { difficulties, questionStatusAction, questionStatuses, type Summary } from '../model';

interface Props {
  item: Summary;
  typeName: string;
  preview: () => void;
  history: () => void;
  edit?: () => void;
  changeStatus?: () => void;
}

export default function QuestionRow({ item, typeName, preview, history, edit, changeStatus }: Props) {
  return <Card size="small" className="question-row">
    <div className="question-row-content">
      <Space size={[0, 4]} wrap>
        <Tag>{typeName}</Tag>
        <Tag>{difficulties[item.difficulty]}</Tag>
        <StatusTag {...questionStatuses[item.status]}/>
        <span className="muted">第 {item.version} 版</span>
      </Space>
      <p>{item.stem}</p>
    </div>
    <Space className="question-row-actions" wrap>
      <Button onClick={preview}>预览</Button>
      <Button onClick={history}>历史版本</Button>
      {edit && <Button onClick={edit}>编辑</Button>}
      {changeStatus && <Button danger={item.status === 'AVAILABLE'} onClick={changeStatus}>
        {questionStatusAction(item.status).label}
      </Button>}
    </Space>
  </Card>;
}
