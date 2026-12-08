import { useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  ApartmentOutlined,
  BellOutlined,
  ClusterOutlined,
  FileTextOutlined,
  HomeOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MessageOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { App as AntdApp, Avatar, Badge, Dropdown, Layout, Menu } from 'antd'
import type { MenuProps } from 'antd'
import { authApi, notificationApi } from '../api'
import { clearAuth, updateUser, useAuth, getUser } from '../auth'
import { can, displayName, isAdmin, isReviewer } from '../utils'
import { MyTeams } from '../components/TeamScope'
import { BrandLogo } from '../components/BrandLogo'

const { Header, Sider, Content } = Layout

type MenuItem = NonNullable<MenuProps['items']>[number]

export default function AppLayout() {
  const user = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { message } = AntdApp.useApp()
  const [unread,setUnread] = useState(0)
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    const original=getUser(); let active=true
    authApi.me().then(value => { if(active && getUser()?.userId===original?.userId) updateUser(value) }).catch(() => undefined)
    return () => { active=false }
  }, [])

  useEffect(() => {
    let active=true, running=false
    const identity=user?.userId
    const load=async () => { if(running) return; running=true; try { const result=await notificationApi.unreadCount(); if(active && getUser()?.userId===identity) setUnread(result.count) } catch { /* 上次计数不伪装成新结果 */ } finally { running=false } }
    setUnread(0); void load()
    const timer=window.setInterval(load,30000)
    window.addEventListener('kh-notifications',load)
    return () => { active=false; clearInterval(timer); window.removeEventListener('kh-notifications',load) }
  },[user?.userId,location.pathname])

  const topKey = useMemo(() => {
    if (location.pathname.startsWith('/favorites') || location.pathname.startsWith('/documents') || location.pathname.startsWith('/admin/reviews')) {
      return '/documents'
    }
    if (location.pathname.startsWith('/search')) return '/search'
    if (location.pathname.startsWith('/chat')) return '/chat'
    if (location.pathname.startsWith('/graph')) return '/graph'
    if (location.pathname.startsWith('/profile')) return '/profile'
    if (location.pathname.startsWith('/notifications')) return '/notifications'
    if (location.pathname.startsWith('/admin')) return '/admin'
    return '/dashboard'
  }, [location.pathname])

  const topItems = useMemo(() => {
    const items: MenuItem[] = [
      { key: '/dashboard', label: '首页大盘', icon: <HomeOutlined /> },
    ]
    if (can(user, 'document:list')) {
      items.push({ key: '/documents', label: '文档管理', icon: <FileTextOutlined /> })
    }
    if (can(user, 'search')) {
      items.push({ key: '/search', label: '文档搜索', icon: <SearchOutlined /> })
      items.push({ key: '/chat', label: 'AI智能问答', icon: <MessageOutlined /> })
      items.push({ key: '/graph', label: '知识图谱', icon: <ClusterOutlined /> })
    }
    if (can(user, 'profile')) {
      items.push({ key: '/profile', label: '个人中心', icon: <UserOutlined /> })
    }
    if (can(user,'document:category') && !isAdmin(user)) items.push({key:'/admin/categories',label:'分类管理',icon:<ApartmentOutlined />})
    if (isAdmin(user)) {
      items.push({ key: '/admin/users', label: '系统管理', icon: <SettingOutlined /> })
    }
    return items
  }, [user])

  const side = useMemo(() => {
    if (topKey === '/documents') {
      const items: MenuItem[] = [
        { key: '/documents', icon: <ReadOutlined />, label: '可见文档' },
        { key: '/documents/mine', icon: <FileTextOutlined />, label: '我的文档' },
        { key: '/favorites', icon: <ReadOutlined />, label: '我的收藏' },
        ...(can(user, 'document:create') ? [{ key: '/documents/new', icon: <FileTextOutlined />, label: '新建文档' }] : []),
      ]
      if (isReviewer(user)) {
        items.push({ key: '/admin/reviews', icon: <BellOutlined />, label: '审核工作台' })
      }
      return { title: '文档管理', items }
    }
    if (topKey === '/search') {
      return {
        title: '文档搜索',
        items: [{ key: '/search', icon: <SearchOutlined />, label: '全文检索' }],
      }
    }
    if (topKey === '/chat') {
      return {
        title: 'AI智能问答',
        items: [{ key: '/chat', icon: <MessageOutlined />, label: '知识问答' }],
      }
    }
    if (topKey === '/graph') {
      return {
        title: '知识图谱',
        items: [
          { key: '/graph', icon: <ApartmentOutlined />, label: '全景图谱' },
        ],
      }
    }
    if (topKey === '/profile') {
      return {
        title: '个人中心',
        items: [{ key: '/profile', icon: <UserOutlined />, label: '账号资料' }],
      }
    }
    if (topKey === '/notifications') return {title:'通知',items:[{key:'/notifications',label:'全部通知',icon:<BellOutlined />}]}
    if (topKey === '/admin' && !isAdmin(user)) return {title:'分类管理',items:[{key:'/admin/categories',label:'分类管理',icon:<ApartmentOutlined />}]}
    if (topKey === '/admin') {
      return {
        title: '系统管理',
        items: [
          { key: '/admin/users', icon: <UserOutlined />, label: '用户管理' },
          { key: '/admin/roles', icon: <SafetyCertificateOutlined />, label: '角色权限' },
          { key: '/admin/teams', icon: <TeamOutlined />, label: '团队管理' },
          { key: '/admin/categories', icon: <ApartmentOutlined />, label: '分类管理' },
          { key: '/admin/notifications', icon: <BellOutlined />, label: '发送通知' },
        ],
      }
    }
    return {
      title: '首页大盘',
      items: [{ key: '/dashboard', icon: <HomeOutlined />, label: '工作概览' }],
    }
  }, [topKey, user])

  // 单入口页面由顶栏导航承接；文档详情及其子页归属“可见文档”。
  const showSider = side.items.length > 1
  const selectedSideKey = /^\/documents\/(?!mine(?:\/|$)|new(?:\/|$))[^/]+(?:\/(?:edit|versions))?\/?$/.test(location.pathname)
    ? '/documents'
    : location.pathname

  return (
    <Layout className="kh-root">
      <Header className="kh-header">
        <button type="button" className="kh-logo" aria-label="Knowledge Hub 首页" onClick={() => navigate('/dashboard')}>
          <BrandLogo />
          <span className="kh-logo-text">Knowledge Hub</span>
        </button>
        <Menu
          className="kh-top-menu"
          mode="horizontal"
          selectedKeys={[topKey === '/admin' ? '/admin/users' : topKey]}
          items={topItems}
          onClick={({ key }) => navigate(key)}
        />
        <div className="kh-header-right">
          <button type="button" className="kh-icon-btn" aria-label="通知" onClick={() => navigate('/notifications')}>
            <Badge count={unread} size="small" className="kh-bell"><BellOutlined /></Badge>
          </button>
          <Dropdown
            menu={{
              items: [
                ...(can(user, 'profile')
                  ? [
                      { key: 'profile', label: '个人中心' },
                      { type: 'divider' as const },
                    ]
                  : []),
                { key: 'logout', label: '退出登录' },
              ],
              onClick: async ({ key }) => {
                if (key === 'profile') navigate('/profile')
                if (key === 'logout') {
                  try { await authApi.logout() }
                  catch { message.warning('已退出本机登录，服务端会话撤销暂未确认') }
                  finally { clearAuth(); navigate('/login') }
                }
              },
            }}
          >
            <div className="kh-user">
              <Avatar size={28} icon={<UserOutlined />} src={user?.avatar || undefined} />
              <span>{displayName(user)}</span><MyTeams compact />
            </div>
          </Dropdown>
        </div>
      </Header>
      <Layout>
        {showSider && <Sider
          className="kh-sider"
          theme="light"
          width={220}
          collapsedWidth={64}
          breakpoint="md"
          onBreakpoint={broken => setCollapsed(broken)}
          collapsible
          collapsed={collapsed}
          trigger={null}
        >
          {!collapsed ? <div className="kh-sider-title">{side.title}</div> : null}
          <Menu
            mode="inline"
            selectedKeys={[selectedSideKey]}
            items={side.items}
            onClick={({ key }) => navigate(key)}
          />
          <button type="button" className="kh-sider-bottom" aria-label={collapsed ? '展开菜单' : '收起菜单'} aria-expanded={!collapsed} onClick={() => setCollapsed((v) => !v)}>
            {collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            {!collapsed ? <span>收起菜单</span> : null}
          </button>
        </Sider>}
        <Content className={`kh-content${showSider ? '' : ' kh-content--no-sider'}`}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  )
}
