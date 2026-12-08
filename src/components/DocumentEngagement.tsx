import { LikeOutlined, LikeFilled, StarOutlined, StarFilled, ShareAltOutlined } from '@ant-design/icons'
import { useEffect, useRef, useState } from 'react'
import { Avatar, Button, Form, Input, List, Modal, Popconfirm, Select, Space, Tag, App as AntdApp } from 'antd'
import { documentApi } from '../api'
import { useAuth } from '../auth'
import { canWriteDocument, formatTime, isAdmin } from '../utils'
import type { CommentItem, DocumentItem, ShareLink } from '../types'
import { useRequestScope } from './useRequestScope'

/** 互动完成后按服务端计数刷新；通知best-effort不影响互动结果。 */
export default function DocumentEngagement({ doc, onChange }: { doc: DocumentItem; onChange: (doc: DocumentItem) => void }) {
  const { message } = AntdApp.useApp()
  const user = useAuth(), guard = useRequestScope(doc.id + ':' + user?.userId)
  const [comments, setComments] = useState<CommentItem[]>([]), [page, setPage] = useState(1)
  const [text, setText] = useState(''), [reply, setReply] = useState<string>(), [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false), [shares, setShares] = useState<ShareLink[]>([])
  const actionLock=useRef(false)
  const writable = canWriteDocument(user, doc)
  async function load(next = page) { const active = guard(); try { const rows = await documentApi.comments(doc.id, next); if (!Array.isArray(rows)) throw new Error('评论返回格式不正确'); if (active()) { setComments(rows); setPage(next) } } catch (e) { if (active()) message.error((e as Error).message) } }
  useEffect(() => { setComments([]); setReply(undefined); setText(''); setShares([]); setOpen(false); setBusy(false); void load(1) }, [doc.id, user?.userId])
  async function action(work: () => Promise<void>) { if (actionLock.current) return; actionLock.current=true; const active = guard(); setBusy(true); try { await work() } catch (e) { if (active()) message.error((e as Error).message) } finally { actionLock.current=false; if (active()) setBusy(false) } }
  async function remove(id: string) { const active = guard(); const res = await documentApi.removeComment(doc.id, id); if (active()) { onChange({ ...doc, commentCount: res.commentCount }); await load() } }
  async function copy(code: string) { try { await navigator.clipboard.writeText(`${location.origin}/share/${code}`); message.success('已复制') } catch { message.warning('复制失败，请手动复制下方链接') } }
  const roots = comments.filter(c => !c.parentId)
  function renderComment(c: CommentItem) {
    return <article className="kh-comment" key={c.id}>
      <Avatar className="kh-comment-avatar" size={32} aria-hidden="true">{Array.from(c.userName || '?')[0].toUpperCase()}</Avatar>
      <div className="kh-comment-body">
        <div className="kh-comment-header">
          <div className="kh-comment-author"><strong>{c.userName}</strong><time>{formatTime(c.createdAt)}</time></div>
          <Space size={4} wrap>
            {!c.parentId && <Button type="text" size="small" onClick={() => setReply(c.id)}>回复</Button>}
            {(c.userId === user?.userId || isAdmin(user)) && <Popconfirm title="确认删除这条评论？" disabled={busy} onConfirm={() => action(() => remove(c.id))}><Button type="text" size="small" danger disabled={busy}>删除评论</Button></Popconfirm>}
          </Space>
        </div>
        <p>{c.content}</p>
      </div>
    </article>
  }
  return <section className="kh-engagement">
    <Space className="kh-engagement-actions" wrap>
      <Button className={`kh-engagement-like${doc.liked ? ' is-active' : ''}`} aria-pressed={!!doc.liked} disabled={busy} onClick={() => { const active = guard(); void action(async () => { const res = await documentApi.toggleLike(doc.id); if (active()) onChange({ ...doc, ...res }) }) }}><span aria-hidden="true">{doc.liked ? <LikeFilled /> : <LikeOutlined />}</span><span>{doc.liked ? '已赞' : '点赞'} {doc.likeCount || 0}</span></Button>
      <Button className={`kh-engagement-favorite${doc.favorited ? ' is-active' : ''}`} aria-pressed={!!doc.favorited} disabled={busy} onClick={() => { const active = guard(); void action(async () => { const res = await documentApi.toggleFavorite(doc.id); if (active()) onChange({ ...doc, ...res }) }) }}><span aria-hidden="true">{doc.favorited ? <StarFilled /> : <StarOutlined />}</span><span>{doc.favorited ? '已收藏' : '收藏'} {doc.favouriteCount || 0}</span></Button>
      {writable && doc.status === 1 && <Button disabled={busy} onClick={() => { const active = guard(); void action(async () => { const rows = await documentApi.shares(doc.id); if (active()) { setShares(rows); setOpen(true) } }) }}><span aria-hidden="true"><ShareAltOutlined /></span><span>分享</span></Button>}
    </Space>
    <h3>评论 {doc.commentCount || 0}</h3>
    {reply && <div className="kh-comment-reply-status" role="status"><span>正在回复 @{comments.find(c => c.id === reply)?.userName || '目标评论作者'}</span><Button type="text" size="small" onClick={() => setReply(undefined)}>取消回复</Button></div>}
    <Input.TextArea aria-label="评论内容" maxLength={2000} rows={3} value={text} onChange={e => setText(e.target.value)} placeholder={reply ? '回复顶层评论' : '写下评论'} />
    <Space style={{ marginTop: 8 }}><Button type="primary" disabled={busy || !text.trim()} onClick={() => { const active = guard(); void action(async () => { const res = await documentApi.addComment(doc.id, text, reply); if (active()) { onChange({ ...doc, commentCount: res.commentCount }); setText(''); setReply(undefined); await load() } }) }}>发表评论</Button></Space>
    <List className="kh-comment-list" dataSource={roots} locale={{ emptyText: '暂无评论' }} renderItem={root => {
      const replies = comments.filter(c => c.parentId === root.id)
      return <List.Item><div className="kh-comment-thread">
        {renderComment(root)}
        {!!replies.length && <div className="kh-comment-replies">{replies.map(renderComment)}</div>}
      </div></List.Item>
    }} />
    <Space wrap><Button disabled={page === 1 || busy} onClick={() => void load(page - 1)}>上一页评论</Button><span>第 {page} 页</span><Button disabled={roots.length < 20 || busy} onClick={() => void load(page + 1)}>下一页评论</Button></Space>
    <Modal title="分享文档" open={open} onCancel={() => setOpen(false)} footer={null} destroyOnHidden>
      <p>生成后，持链接者无需登录即可读取此文档；设置密码后还需密码。下架、重新发布或修改访问范围后，旧链接失效。</p>
      <Form initialValues={{ expire: 7 }} layout="vertical" onFinish={values => { const active = guard(); void action(async () => { const row = await documentApi.createShare(doc.id, { password: values.password || undefined, permanent: values.expire === 'permanent', expireDays: values.expire === 'permanent' ? undefined : values.expire }); if (active()) { setShares(prev => [row, ...prev]); message.success('分享已创建'); await copy(row.code) } }) }}>
        <Form.Item name="password" label="访问密码"><Input.Password maxLength={32} autoComplete="new-password" /></Form.Item>
        <Form.Item name="expire" label="有效期"><Select options={[{ value: 1, label: '1天' }, { value: 7, label: '7天' }, { value: 30, label: '30天' }, { value: 'permanent', label: '长期有效（明确授权）' }]} /></Form.Item>
        <Button htmlType="submit" loading={busy}>生成分享链接</Button>
      </Form>
      <List className="kh-share-links" dataSource={shares} locale={{ emptyText: '尚未生成分享链接' }} renderItem={s => <List.Item><div className="kh-share-link-card"><p className="kh-share-url">{location.origin}/share/{s.code}</p><div className="kh-share-link-meta"><Tag color={s.needPassword ? 'gold' : 'blue'}>{s.needPassword ? '需要密码' : '无需密码'}</Tag><span>{s.expireAt ? `有效期至 ${formatTime(s.expireAt)}` : '长期有效'}</span></div><Space wrap><Button onClick={() => void copy(s.code)}>复制</Button><Button disabled={busy} onClick={() => { const active = guard(); void action(async () => { await documentApi.revokeShare(doc.id, s.id); if (active()) setShares(prev => prev.filter(r => r.id !== s.id)) }) }}>关闭分享</Button></Space></div></List.Item>} />
    </Modal>
  </section>
}
