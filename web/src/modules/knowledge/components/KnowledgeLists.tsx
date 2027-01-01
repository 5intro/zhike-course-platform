import { Button, Card, List, Modal, Popconfirm, Space } from 'antd';
import { EmptyState } from '../../../shared/ui/Feedback';
import { StatusTag } from '../../../shared/ui/Page';
import { edgeLabel, type KnowledgeEdge, type KnowledgeNode } from '../model';

export function NodeDetails({ node, chapter, close, edit }: {
  node: KnowledgeNode; chapter?: string; close: () => void; edit?: () => void;
}) {
  return <Modal open title={node.name} onCancel={close} footer={<Space>
    {edit && <Button type="primary" onClick={edit}>编辑知识点</Button>}
    <Button onClick={close}>关闭</Button>
  </Space>}>
    <p>{chapter} <StatusTag label={node.status === 'ACTIVE' ? '启用' : '停用'}/></p>
    <p className="knowledge-description">{node.description || '暂无描述'}</p>
  </Modal>;
}

export function RelationsList({ edges, nodes, remove, pending, disabled }: {
  edges: KnowledgeEdge[]; nodes: ReadonlyMap<string, KnowledgeNode>;
  remove?: (id: string) => Promise<void>; pending?: string; disabled: boolean;
}) {
  function label(edge: KnowledgeEdge) {
    const symbol = edge.kind === 'PREREQUISITE' ? '→' : '↔';
    return `${nodes.get(edge.sourceId)?.name} ${symbol} ${nodes.get(edge.targetId)?.name}`;
  }
  return <Card title={<h2>关系列表</h2>}>
    <List dataSource={edges} rowKey="id" pagination={edges.length > 10 ? { pageSize: 10 } : false}
      locale={{ emptyText: <EmptyState description="当前范围没有知识点关系"/> }}
      renderItem={edge => <List.Item extra={remove && <Popconfirm title="删除这条关系？" description={label(edge)}
        disabled={disabled} onConfirm={() => { if (!disabled) return remove(edge.id); }}>
        <Button danger type="link" disabled={disabled} loading={pending === edge.id}>删除关系</Button>
      </Popconfirm>}>
        <Space wrap><StatusTag label={edgeLabel[edge.kind]}/><span>{label(edge)}</span></Space>
      </List.Item>}/>
  </Card>;
}
