import { Alert, Button, Empty, Spin } from 'antd';
import { errorText } from '../http/client';

export function Loading() { return <div className="page-loading"><Spin size="large"/><span>正在加载课程空间</span></div>; }
export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  return <Alert type="error" showIcon message="暂时无法完成操作" description={errorText(error)} action={retry && <Button onClick={retry}>重试</Button>}/>;
}
export function EmptyState({ description }: { description: string }) { return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={description}/>; }
