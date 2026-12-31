import { useState } from 'react';
import { PageHeader, StatusTag } from '../../../shared/ui/Page';
import { App, Alert, Button, Modal, Popconfirm, Space, Table, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, type User } from '../../../shared/auth/AuthProvider';
import { api, errorText, type PageResult } from '../../../shared/http/client';
import { Failure } from '../../../shared/ui/Feedback';

const statusLabel: Record<string, string> = { PENDING: '待审核', ACTIVE: '正常', REJECTED: '已拒绝', DISABLED: '已禁用' };
export default function UsersPage() {
  const { user } = useAuth(); const { message } = App.useApp(); const cache = useQueryClient(); const [page, setPage] = useState(1); const [secret, setSecret] = useState<string>();
  const users = useQuery({ queryKey: ['users', user?.id, page], queryFn: ({ signal }) => api<PageResult<User>>(`/admin/users?page=${page}`, { signal }) });
  const change = useMutation({ mutationFn: ({ id, status }: { id: string; status: string }) => api(`/admin/users/${id}/status`, { method: 'PATCH', body: { status } }), onSuccess: () => { cache.invalidateQueries({ queryKey: ['users'] }); message.success('账号状态已更新，旧会话已失效'); }, onError: e => message.error(errorText(e)) });
  const reset = useMutation({ mutationFn: (id: string) => api<{ initialPassword: string }>(`/admin/users/${id}/password-reset`, { method: 'POST' }), onSuccess: value => setSecret(value.initialPassword), onError: e => message.error(errorText(e)) });
  return <>
    <PageHeader eyebrow="ACCOUNT ADMINISTRATION" title="账号管理" count={users.data?.total}
      description="审核教师注册，维护账号状态与初始密码。"/>
    {users.isError ? <Failure error={users.error} retry={() => users.refetch()}/> : <Table rowKey="id" scroll={{ x: 1000 }} loading={users.isPending} dataSource={users.data?.items ?? []} pagination={{ current: page, pageSize: 20, total: users.data?.total, showSizeChanger: false, onChange: setPage }} columns={[
      { title: '登录账号', dataIndex: 'loginName' }, { title: '姓名', dataIndex: 'displayName' }, { title: '学号', dataIndex: 'studentNo', render: (v: string | null) => v ?? '—' }, { title: '角色', dataIndex: 'role', render: (v: User['role']) => ({ ADMIN: '管理员', TEACHER: '教师', STUDENT: '学生' })[v] },
      { title: '状态', dataIndex: 'status', render: (s: string) => <StatusTag color={s === 'ACTIVE' ? 'success' : s === 'PENDING' ? 'warning' : 'default'} label={statusLabel[s] ?? s}/> },
      { title: '操作', render: (_, row: User) => row.id === user?.id ? <span className="muted">当前账号</span> : <Space wrap>
        {row.status === 'PENDING' ? <><Button type="link" disabled={change.isPending} onClick={() => change.mutate({ id: row.id, status: 'ACTIVE' })}>通过审核</Button><Popconfirm title="拒绝该教师注册？" onConfirm={() => change.mutate({ id: row.id, status: 'REJECTED' })}><Button type="link" danger disabled={change.isPending}>拒绝</Button></Popconfirm></> : <Popconfirm title={row.status === 'ACTIVE' ? '禁用账号并使旧会话失效？' : '恢复账号？'} onConfirm={() => change.mutate({ id: row.id, status: row.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE' })}><Button type="link" disabled={change.isPending}>{row.status === 'ACTIVE' ? '禁用' : '恢复'}</Button></Popconfirm>}
        <Popconfirm title="重置密码并使旧会话失效？" onConfirm={() => reset.mutate(row.id)}><Button type="link" disabled={reset.isPending}>重置密码</Button></Popconfirm>
      </Space> },
    ]}/>}
    <Modal open={!!secret} title="新初始密码" onCancel={() => setSecret(undefined)} footer={<Button type="primary" onClick={() => setSecret(undefined)}>已妥善保存</Button>} destroyOnHidden><Alert className="section-gap" type="warning" showIcon message="仅本次展示，请交给对应用户；首次登录需改密。"/><Typography.Paragraph copyable code>{secret}</Typography.Paragraph></Modal>
  </>;
}
