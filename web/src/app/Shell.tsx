import { App, Avatar, Button, Menu, Space, Tag } from 'antd';
import { BookOutlined, TeamOutlined, ImportOutlined, UserOutlined, LogoutOutlined } from '@ant-design/icons';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { forgetSession, logout, useAuth } from '../shared/auth/AuthProvider';
import { errorText } from '../shared/http/client';

export default function Shell() {
  const { user } = useAuth(); const { message } = App.useApp(); const cache = useQueryClient(); const location = useLocation();
  if (!user) return null;
  const items = user.role === 'ADMIN' ? [{ key: '/admin/users', icon: <TeamOutlined/>, label: <Link to="/admin/users">账号管理</Link> }] : [
    { key: '/courses', icon: <BookOutlined/>, label: <Link to="/courses">我的课程</Link> },
    ...(user.role === 'TEACHER' ? [
      { key: '/classes', icon: <TeamOutlined/>, label: <Link to="/classes">班级与学生</Link> },
      { key: '/student-imports', icon: <ImportOutlined/>, label: <Link to="/student-imports">名单导入</Link> },
    ] : []),
  ];
  items.push({ key: '/account', icon: <UserOutlined/>, label: <Link to="/account">个人中心</Link> });
  return <div className="app-shell">
    <aside className="sidebar"><Link to="/" className="brand"><span className="brand-mark">知</span><span>知课<small>课程智慧教学平台</small></span></Link>
      <div className="nav-caption">教学空间</div><Menu mode="inline" items={items} selectedKeys={[items.find(x => location.pathname.startsWith(x.key))?.key ?? '']}/>
      <div className="sidebar-note"><span className="status-dot"/>让教学有序，让学习发生。<small>课程 · 班级 · 学习记录</small></div>
    </aside>
    <div className="workspace"><header className="topbar"><span>教学工作台</span><Space><Tag bordered={false}>{({ ADMIN: '管理员', TEACHER: '教师', STUDENT: '学生' })[user.role]}</Tag><Avatar style={{ background: '#dbe9e4', color: '#294f43' }}>{user.displayName.slice(0, 1)}</Avatar><span>{user.displayName}</span>
      <Button type="text" icon={<LogoutOutlined/>} aria-label="退出登录" onClick={async () => { try { await logout(); await forgetSession(cache); } catch (e) { message.error(errorText(e)); } }}/></Space></header>
      <main className="main-content"><Outlet/></main><footer>知课 · 把每一次教学，连接起来</footer>
    </div>
  </div>;
}
