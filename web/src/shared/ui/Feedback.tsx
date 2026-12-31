import { Alert, Button, Empty, Spin } from 'antd';
import { errorText } from '../http/client';
import { failurePolicy } from './feedbackPolicy';

export function Loading() { return <div role="status" className="page-loading"><Spin size="large"/><span>正在加载课程空间</span></div>; }
export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  const policy = failurePolicy(error);
  return <Alert type="error" showIcon message={policy.title} description={errorText(error)}
    action={policy.retry && retry ? <Button onClick={retry}>重试</Button> : undefined}/>;
}
export function EmptyState({ description }: { description: string }) { return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={description}/>; }
