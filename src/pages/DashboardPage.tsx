import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRightOutlined,
  ClusterOutlined,
  CommentOutlined,
  EyeOutlined,
  FileTextOutlined,
  LikeOutlined,
  MessageOutlined,
  PlusOutlined,
  SearchOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { Avatar, Button, Card, Col, Row, Skeleton, Statistic, Table, Tag } from 'antd'
import { documentApi, userApi } from '../api'
import type { DocumentItem, UserStats } from '../types'
import { useAuth } from '../auth'
import { DOC_STATUS, can, displayName, formatTime, visibilityMeta } from '../utils'
import { FileTypeIcon } from '../components/FileTypeIcon'
import { MyTeams } from '../components/TeamScope'

export default function DashboardPage() {
  const user = useAuth()
  const navigate = useNavigate()
  const identity = user?.userId
  const canListDocs = can(user, 'document:list')
  const canSearch = can(user, 'search')
  const [statsResult, setStatsResult] = useState<{ identity: string; value: UserStats | null } | null>(null)
  const [docsResult, setDocsResult] = useState<{ identity: string; value: DocumentItem[]; allowed: boolean } | null>(null)

  // 加载态由请求身份派生，避免 effect 中同步更新；清理后忽略旧账号的返回值。
  const statsLoading = Boolean(identity && statsResult?.identity !== identity)
  const stats = statsResult?.identity === identity ? statsResult?.value : null
  const docsLoading = Boolean(identity && canListDocs && (docsResult?.identity !== identity || !docsResult?.allowed))
  const docs = canListDocs && docsResult && docsResult.identity === identity && docsResult.allowed ? docsResult.value : []

  useEffect(() => {
    if (!identity) return
    let active = true
    userApi.stats()
      .then(value => { if (active) setStatsResult({ identity, value }) })
      .catch(() => { if (active) setStatsResult({ identity, value: null }) })
    return () => { active = false }
  }, [identity])

  useEffect(() => {
    if (!identity) return
    let active = true
    // 撤销权限时不发文档请求，同时异步清除缓存，恢复权限后重新显示加载态。
    const request = canListDocs ? documentApi.list({ page: 1, pageSize: 8 }).then(res => res.items) : Promise.resolve([])
    request
      .then(value => { if (active) setDocsResult({ identity, value, allowed: canListDocs }) })
      .catch(() => { if (active) setDocsResult({ identity, value: [], allowed: canListDocs }) })
    return () => { active = false }
  }, [identity, canListDocs])

  const metrics = [
    { title: '我的文档', value: stats?.documentCount, icon: <FileTextOutlined />, tone: 'blue' },
    { title: '浏览合计', value: stats?.viewCount, icon: <EyeOutlined />, tone: 'cyan' },
    { title: '点赞合计', value: stats?.likeCount, icon: <LikeOutlined />, tone: 'amber' },
    { title: '评论合计', value: stats?.commentCount, icon: <CommentOutlined />, tone: 'green' },
  ]
  const shortcuts = [
    { title: '文档管理', description: '创作、多格式解析与权限流转', path: '/documents', icon: <FileTextOutlined />, tone: 'blue', visible: canListDocs },
    { title: '文档搜索', description: '全文高亮检索与分类过滤', path: '/search', icon: <SearchOutlined />, tone: 'cyan', visible: canSearch },
    { title: 'AI 问答', description: '融合知识库与图谱的多轮对话', path: '/chat', icon: <MessageOutlined />, tone: 'blue', visible: canSearch },
    { title: '知识图谱', description: '实体关系全景探索与溯源', path: '/graph', icon: <ClusterOutlined />, tone: 'green', visible: canSearch },
  ].filter(item => item.visible)

  return (
    <div className="kh-dashboard">
      <section className="kh-dashboard-hero" aria-labelledby="kh-dashboard-title">
        <div className="kh-dashboard-welcome">
          <Avatar className="kh-dashboard-avatar" size={48} icon={<UserOutlined />} src={user?.avatar || undefined} />
          <div className="kh-dashboard-intro">
            <h1 id="kh-dashboard-title">你好，{displayName(user)}</h1>
            <p>从一份文档、一个问题开始，连接你的团队知识。</p>
            <div className="kh-dashboard-teams"><span><TeamOutlined /> 所属团队</span><MyTeams /></div>
          </div>
        </div>
        <div className="kh-dashboard-actions">
          {canSearch && <Button type="primary" icon={<MessageOutlined />} onClick={() => navigate('/chat')}>AI 智能问答</Button>}
          {can(user, 'document:create') && <Button icon={<PlusOutlined />} onClick={() => navigate('/documents/new')}>新建文档</Button>}
        </div>
      </section>

      <section aria-label="个人知识贡献" aria-busy={statsLoading}>
        <Row gutter={[16, 16]}>
          {metrics.map(metric => (
            <Col xs={12} sm={12} lg={6} key={metric.title}>
              <Card className="kh-metric-card">
                <span className={`kh-dashboard-icon kh-tone-${metric.tone}`} aria-hidden="true">{metric.icon}</span>
                {statsLoading ? <div className="kh-metric-loading"><span>{metric.title}</span><Skeleton.Input active size="small" /></div>
                  : <Statistic title={metric.title} value={metric.value ?? 0} />}
              </Card>
            </Col>
          ))}
        </Row>
      </section>

      {shortcuts.length > 0 && <section aria-labelledby="kh-shortcuts-title">
        <h2 id="kh-shortcuts-title" className="kh-dashboard-section-title">知识工作台</h2>
        <Row gutter={[16, 16]}>
          {shortcuts.map(item => (
            <Col xs={24} sm={12} lg={6} key={item.path}>
              <Link className="kh-shortcut" to={item.path}>
                <span className={`kh-dashboard-icon kh-tone-${item.tone}`} aria-hidden="true">{item.icon}</span>
                <ArrowRightOutlined className="kh-shortcut-arrow" aria-hidden="true" />
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </Link>
            </Col>
          ))}
        </Row>
      </section>}

      {canListDocs && <section className="kh-page kh-dashboard-docs" aria-labelledby="kh-recent-docs-title">
        <div className="kh-dashboard-section-header">
          <h2 id="kh-recent-docs-title" className="kh-dashboard-section-title">最近可见文档</h2>
          <Link to="/documents">查看全部 <ArrowRightOutlined aria-hidden="true" /></Link>
        </div>
        <Table
          rowKey="id"
          size="middle"
          pagination={false}
          loading={docsLoading}
          scroll={{ x: 640 }}
          locale={{ emptyText: '暂无可见文档' }}
          dataSource={docs}
          columns={[
            {
              title: '标题',
              dataIndex: 'title',
              render: (title: string, row: DocumentItem) => (
                <Link to={`/documents/${row.id}`} className="kh-dashboard-doc-link">
                  <FileTypeIcon name={title} /><span>{title}</span>
                </Link>
              ),
            },
            {
              title: '状态',
              dataIndex: 'status',
              width: 100,
              render: (status: number) => (
                <Tag color={DOC_STATUS[status]?.color}>{DOC_STATUS[status]?.label ?? status}</Tag>
              ),
            },
            { title: '可见性', render: (_: unknown, row: DocumentItem) => <Tag color={visibilityMeta(row).color}>{visibilityMeta(row).label}</Tag> },
            { title: '更新时间', dataIndex: 'updatedAt', width: 168, render: formatTime },
          ]}
        />
      </section>}
    </div>
  )
}
