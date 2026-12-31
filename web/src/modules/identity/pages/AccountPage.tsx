import { App, Alert, Button, Card, Form, Input, Descriptions } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { forgetSession, useAuth } from '../../../shared/auth/AuthProvider';
import { api, clearCsrf, errorText } from '../../../shared/http/client';
import { PageHeader } from '../../../shared/ui/Page';

export default function AccountPage() {
  const { user } = useAuth(); const cache = useQueryClient(); const { message } = App.useApp();
  const profile = useMutation({ mutationFn: (v: { displayName: string }) => api('/me', { method: 'PATCH', body: v }), onSuccess: () => { cache.invalidateQueries({ queryKey: ['me'] }); message.success('个人资料已更新'); }, onError: e => message.error(errorText(e)) });
  const password = useMutation({ mutationFn: (v: { oldPassword: string; newPassword: string }) => api('/me/password', { method: 'POST', body: { oldPassword: v.oldPassword, newPassword: v.newPassword } }), onSuccess: async () => { clearCsrf(); await forgetSession(cache); message.success('密码已修改，请使用新密码重新登录'); }, onError: e => message.error(errorText(e)) });
  if (!user) return null;
  return <>
    <PageHeader eyebrow="ACCOUNT" title="个人中心" description="维护个人资料与账号安全。"/>
    {user.mustChangePassword && <Alert className="section-gap" type="warning" showIcon message="请先修改初始密码" description="完成改密并重新登录后，即可进入教学空间。"/>}
    <div className="two-columns"><Card title="个人资料"><Descriptions column={1} items={[{ key: 'login', label: '登录账号', children: user.loginName }, { key: 'number', label: '学号', children: user.studentNo ?? '—' }]}/>
      <Form layout="vertical" initialValues={{ displayName: user.displayName }} onFinish={v => profile.mutate(v)}><Form.Item label="姓名" name="displayName" rules={[{ required: true, whitespace: true, max: 80, message: '请填写姓名' }]}><Input/></Form.Item><Button htmlType="submit" loading={profile.isPending}>保存资料</Button></Form></Card>
      <Card title="修改密码"><Form layout="vertical" onFinish={v => password.mutate(v)}>
        <Form.Item label="原密码" name="oldPassword" rules={[{ required: true }]}><Input.Password autoComplete="current-password"/></Form.Item>
        <Form.Item label="新密码" name="newPassword" rules={[{ required: true, min: 12, max: 64, message: '新密码应为12–64个字符' }]}><Input.Password autoComplete="new-password"/></Form.Item>
        <Form.Item label="确认新密码" name="confirm" dependencies={['newPassword']} rules={[{ required: true }, ({ getFieldValue }) => ({ validator: (_, value) => value === getFieldValue('newPassword') ? Promise.resolve() : Promise.reject(new Error('两次输入不一致')) })]}><Input.Password autoComplete="new-password"/></Form.Item>
        <Button type="primary" htmlType="submit" loading={password.isPending}>修改并重新登录</Button>
      </Form></Card></div>
  </>;
}
