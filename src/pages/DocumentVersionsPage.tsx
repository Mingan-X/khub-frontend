import { useEffect, useState } from 'react'
import { Button, Empty, List, Space, Spin, Tag, App as AntdApp } from 'antd'
import { useNavigate, useParams } from 'react-router-dom'
import { documentApi } from '../api'
import type { DocumentVersion } from '../types'
import { DocumentMarkdown } from '../components/DocumentMarkdown'
import { useRequestScope } from '../components/useRequestScope'
import { useAuth } from '../auth'
import { can, formatTime } from '../utils'

export default function DocumentVersionsPage() {
  const { message, modal } = AntdApp.useApp()
  const { id = '' } = useParams(), navigate = useNavigate(), user = useAuth(), guard = useRequestScope(id + ':' + user?.userId)
  const [items, setItems] = useState<DocumentVersion[]>([]), [current, setCurrent] = useState<DocumentVersion>(), [page, setPage] = useState(1), [busy, setBusy] = useState(false), [status, setStatus] = useState(0)
  async function load(next = page) { const active = guard(); try { const [rows, doc] = await Promise.all([documentApi.versions(id, next), can(user,'document:list') ? documentApi.get(id) : Promise.resolve(null)]); if (active()) { setItems(rows); setPage(next); setStatus(doc?.status ?? rows[0]?.documentStatus ?? 3); setCurrent(undefined) } } catch (e) { if (active()) message.error((e as Error).message) } }
  useEffect(() => { setItems([]); setCurrent(undefined); void load(1) }, [id, user?.userId])
  return <div className="kh-page kh-versions-page"><header className="kh-page-heading"><div className="kh-version-heading"><Button onClick={() => navigate(`/documents/${id}`)}>返回文档</Button><h2>历史版本</h2></div></header><p className="kh-version-rules">恢复会创建新版本，保留原记录；已发布文档请先下架，待审稿不能恢复。</p>
    <div className="kh-version-layout"><List className="kh-version-list" dataSource={items} locale={{ emptyText: '暂无历史版本' }} renderItem={item => <List.Item className={current?.id === item.id ? 'is-selected' : undefined}><Button aria-pressed={current?.id === item.id} disabled={busy} onClick={async () => { const active = guard(); setBusy(true); try { const row = await documentApi.version(id, item.id); if (active()) setCurrent(row) } catch (e) { if (active()) message.error((e as Error).message) } finally { if (active()) setBusy(false) } }}>v{item.version} {item.title}</Button><time>{formatTime(item.createdAt)}</time></List.Item>} />
      <section className="kh-version-preview" aria-busy={busy}>{busy && <div className="kh-version-loading" role="status"><Spin size="small" /><span>正在加载版本…</span></div>}{!current && !busy && <Empty description="请从左侧选择历史版本预览正文快照" />}{current && <><header className="kh-version-preview-header"><div><Tag color="blue">v{current.version}</Tag><h3>{current.title}</h3></div><div className="kh-version-preview-actions">{(status === 1 || status === 3) && <Tag>{status === 1 ? '当前文档已发布，下架后可恢复' : '当前文档待审核，暂不可恢复'}</Tag>}<Button disabled={busy || status === 1 || status === 3 || !can(user, 'document:edit') || !can(user, 'document:version')} onClick={() => modal.confirm({ title: `将v${current.version}恢复为新版本？`, content: '只恢复标题、正文和摘要，不修改团队、分类或公开范围。', onOk: async () => { const active = guard(); setBusy(true); try { await documentApi.restoreVersion(id, current.id); if (active()) { message.success('已恢复为新版本'); await load() } } finally { if (active()) setBusy(false) } } })}>恢复此版本</Button></div></header><DocumentMarkdown content={current.content || ''} /></>}</section>
    </div><Space className="kh-version-pagination" wrap><Button disabled={page === 1 || busy} onClick={() => void load(page - 1)}>上一页</Button><span>第{page}页</span><Button disabled={items.length < 20 || busy} onClick={() => void load(page + 1)}>下一页</Button></Space>
  </div>
}
