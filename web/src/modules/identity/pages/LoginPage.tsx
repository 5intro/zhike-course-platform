import { useState } from 'react';
import { App, Button, Form, Input, Tabs } from 'antd';
import { ArrowRightOutlined, BookOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { login, refreshSession, useAuth } from '../../../shared/auth/AuthProvider';
import { api, errorText } from '../../../shared/http/client';
import { Loading } from '../../../shared/ui/Feedback';

export default function LoginPage() {
  const { user, loading } = useAuth(); const cache = useQueryClient(); const { message } = App.useApp(); const [tab, setTab] = useState('login');
  const signIn = useMutation({ mutationFn: (v: { loginName: string; password: string }) => login(v.loginName, v.password), onSuccess: () => refreshSession(cache), onError: e => message.error(errorText(e)) });
  const register = useMutation({ mutationFn: (v: { loginName: string; displayName: string; password: string }) => api('/teacher-registrations', { method: 'POST', body: v }), onSuccess: () => { message.success('注册已提交，请等待管理员审核后登录'); setTab('login'); }, onError: e => message.error(errorText(e)) });
  if (loading) return <Loading/>; if (user) return <Navigate to={user.mustChangePassword ? '/account' : '/'} replace/>;
  return <div className="login-page"><section className="login-story"><div className="brand light"><span className="brand-mark">知</span><span>知课<small>课程智慧教学平台</small></span></div><div className="story-content"><span className="eyebrow">TEACHING & LEARNING</span><h1>每一门课程，<br/>都有条理地生长。</h1><p>从课程组织到学生参与，把教学过程中的每一步连接起来。</p><div className="story-line"><BookOutlined/>属于教师与学生的共同学习空间</div></div><div className="orbit orbit-one"/><div className="orbit orbit-two"/></section>
    <section className="login-panel"><div className="login-card"><span className="eyebrow">欢迎来到知课</span><h2>开启你的教学空间</h2><p className="muted">教师和学生使用各自账号进入。</p><Tabs activeKey={tab} onChange={setTab} items={[{ key: 'login', label: '账号登录' }, { key: 'register', label: '教师注册' }]}/>
      {tab === 'login' ? <Form layout="vertical" onFinish={v => signIn.mutate(v)} requiredMark={false}>
        <Form.Item label="登录名 / 学号" name="loginName" rules={[{ required: true, message: '请输入登录名或学号' }]}><Input size="large" autoComplete="username" maxLength={64} placeholder="请输入账号"/></Form.Item>
        <Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }]}><Input.Password size="large" autoComplete="current-password" maxLength={64} placeholder="请输入密码"/></Form.Item>
        <Button type="primary" size="large" htmlType="submit" block loading={signIn.isPending} icon={<ArrowRightOutlined/>}>进入工作台</Button>
        <p className="form-hint">学生账号由课程教师导入。忘记密码请联系管理员。</p>
      </Form> : <Form layout="vertical" onFinish={v => register.mutate(v)} requiredMark={false}>
        <Form.Item label="姓名" name="displayName" rules={[{ required: true, whitespace: true, message: '请输入姓名' }]}><Input maxLength={80}/></Form.Item>
        <Form.Item label="登录名" name="loginName" rules={[{ required: true, pattern: /^[A-Za-z][A-Za-z0-9_.-]{2,39}$/, message: '以字母开头，3–40位字母、数字、点、短横线或下划线' }]}><Input autoComplete="username"/></Form.Item>
        <Form.Item label="密码" name="password" rules={[{ required: true, min: 12, max: 64, message: '密码应为12–64个字符' }]}><Input.Password autoComplete="new-password"/></Form.Item>
        <Button htmlType="submit" type="primary" block loading={register.isPending}>提交教师注册</Button><p className="form-hint">管理员审核通过后即可开始建课。</p>
      </Form>}
    </div></section>
  </div>;
}
