import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useChat } from '@ai-sdk/react'
import { CommentOutlined, DeleteOutlined, DownOutlined, EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { App as AntdApp, Alert, Button, Empty, Input, InputNumber, Modal, Popconfirm, Space, Spin, Typography } from 'antd'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { aiApi } from '../api'
import type { ChatMessage, ChatSession, ChatSource } from '../types'
import { formatTime } from '../utils'
import { ChatMessageParts, historyToUIMessages, type KhUIMessage } from '../components/ChatMessageParts'
import { chatTransport } from '../api/chatStream'

type Bubble = { id: string; role: 'user' | 'assistant'; content: string; sources?: ChatSource[] | null }
type LocalTurn = { key: string; question: string; status: 'pending' | 'failed' | 'temporary' | 'stopped'; answer?: string; error?: string; ragOnly?: boolean }
const explain = (error: unknown) => error instanceof Error ? error.message : '服务暂不可用，请稍后重试'
const starterPrompts = [
  { topic: '发布验证', question: '上线前如何做金丝雀验证？' },
  { topic: '检索原理', question: '知识库混合检索与重排是如何协同的？' },
  { topic: '文档权限', question: '团队文档与公开文档的可见性规则是什么？' },
  { topic: '知识梳理', question: '帮我总结近期已发布技术规范的核心要点' },
]

/** 流仅属于发送时会话；最近历史由后端核验并加载，客户端不拼接模型历史。 */
export default function ChatPage() {
  const { message } = AntdApp.useApp()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const sessionId = params.get('session') || undefined
  const key = sessionId || 'new'
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [total, setTotal] = useState(0)
  const [listPage, setListPage] = useState(1)
  const [listError, setListError] = useState('')
  const [listLoading, setListLoading] = useState(false)
  const [history, setHistory] = useState<{ key: string; rows: Bubble[]; loading: boolean; error: string }>({ key, rows: [], loading: false, error: '' })
  const [input, setInput] = useState('')
  const inputRef = useRef<TextAreaRef>(null)
  const [topK, setTopK] = useState(5)
  const [sending, setSending] = useState(false)
  const [creating, setCreating] = useState(false)
  const [localTurn, setLocalTurn] = useState<LocalTurn | null>(null)
  const [status, setStatus] = useState('')
  const [historyRefresh, setHistoryRefresh] = useState(0)
  const [rename, setRename] = useState<ChatSession | null>(null)
  const [title, setTitle] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [memory, setMemory] = useState<{ enabled: boolean; pendingCleanup: number } | null>(null)
  const [memoryBusy, setMemoryBusy] = useState(false)
  const [memoryError, setMemoryError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    aiApi.memoryStatus(controller.signal).then(value => {
      if (!controller.signal.aborted) { setMemory(value); setMemoryError('') }
    }).catch(error => { if (!controller.signal.aborted) setMemoryError(explain(error)) })
    return () => controller.abort()
  }, [])
  const logRef = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const programmaticScroll = useRef(false)
  const scrollFrame = useRef<number | null>(null)
  const touchY = useRef<number | null>(null)
  const [showJump, setShowJump] = useState(false)
  const pin = useCallback((value: boolean) => {
    pinned.current = value
    if (!value && scrollFrame.current != null) {
      cancelAnimationFrame(scrollFrame.current); scrollFrame.current = null
    }
    const el = logRef.current
    setShowJump(!value && Boolean(el && el.scrollHeight > el.clientHeight + 8))
  }, [])
  const scrollBottom = useCallback(() => {
    const el = logRef.current
    if (!el || !pinned.current) return
    programmaticScroll.current = true
    el.scrollTop = el.scrollHeight
    scrollFrame.current = requestAnimationFrame(() => { programmaticScroll.current = false; scrollFrame.current = null })
  }, [])
  useLayoutEffect(() => { pin(true) }, [key, pin])
  const activeKey = useRef(key)
  const mounted = useRef(false)
  const busy = useRef(false)
  const pendingKey = useRef<string | null>(null)
  const listSequence = useRef(0)
  const historySequence = useRef(0)
  const savedSession = useRef<string | null>(null)
  const streamFailure = useRef('')
  const stopped = useRef(false)
  const [invalidated, setInvalidated] = useState(false)
  const finishedMessage = useRef<KhUIMessage | null>(null)
  const [completed, setCompleted] = useState<{ key: string; question: string; message: KhUIMessage } | null>(null)
  const transport = useMemo(() => chatTransport(), [])
  const live = useChat<KhUIMessage>({
    transport,
    onData: part => {
      if (part.type === 'data-memory-notice' && pendingKey.current === activeKey.current && mounted.current) {
        setStatus(previous => [previous, part.data.text].filter(Boolean).join('；'))
      }
      if (part.type === 'data-saved') savedSession.current = part.data.sessionId
      if (part.type === 'data-failure') {
        streamFailure.current = part.data.text
        if (mounted.current && part.data.stage !== 'save') setInvalidated(true)
      }
      if (part.type === 'data-rag' && pendingKey.current === activeKey.current && mounted.current) {
        const notes = []
        if (part.data.mode === 'keyword') notes.push('本次使用关键词检索')
        if (['fallback', 'not-configured'].includes(part.data.rerank)) notes.push('精细排序暂不可用，已使用合并排序')
        if (part.data.stale) notes.push('已排除过时内容')
        setStatus(notes.join('；'))
      }
    },
    onError: error => { streamFailure.current = error.message },
    onFinish: result => {
      finishedMessage.current = result.message
      if (result.isDisconnect && !savedSession.current) streamFailure.current = '连接中断，请刷新记录核对后再决定是否重发'
    },
  })
  const stopStream = useRef(live.stop)
  stopStream.current = live.stop
  useLayoutEffect(() => {
    if (activeKey.current !== key) setInput('')
    activeKey.current = key
  }, [key])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => () => { void stopStream.current() }, [])

  const loadSessions = useCallback(async (page = 1) => {
    const sequence = ++listSequence.current
    setListLoading(true); setListError('')
    try {
      const result = await aiApi.sessions(page, 50)
      if (!mounted.current || sequence !== listSequence.current) return
      setSessions(previous => page === 1 ? result.items : [...new Map([...previous, ...result.items].map(item => [item.id, item])).values()])
      setTotal(result.total); setListPage(page)
    } catch (error) { if (mounted.current && sequence === listSequence.current) setListError(explain(error)) }
    finally { if (mounted.current && sequence === listSequence.current) setListLoading(false) }
  }, [])
  useEffect(() => { void loadSessions() }, [loadSessions])

  useEffect(() => {
    const sequence = ++historySequence.current
    const controller = new AbortController()
    setStatus('')
    setHistory({ key, rows: [], loading: Boolean(sessionId), error: '' })
    if (sessionId) aiApi.messages(sessionId, controller.signal).then((rows: ChatMessage[]) => {
      if (!controller.signal.aborted && mounted.current && sequence === historySequence.current) setHistory({ key, rows, loading: false, error: '' })
    }).catch(error => {
      if (!controller.signal.aborted && mounted.current && sequence === historySequence.current) setHistory({ key, rows: [], loading: false, error: explain(error) })
    })
    return () => { controller.abort() }
  }, [sessionId, key, historyRefresh])

  useEffect(() => {
    const listener = (event: Event) => {
      if (pendingKey.current !== activeKey.current) return
      const detail = (event as CustomEvent<{ mode: string; rerank: string; stale: number }>).detail
      const notes = []
      if (detail.mode === 'keyword') notes.push('语义检索暂不可用，本次使用关键词检索')
      if (['fallback', 'not-configured'].includes(detail.rerank)) notes.push('精细排序暂不可用，已使用合并排序')
      if (detail.stale) notes.push('部分资料更新中，已排除过时内容')
      setStatus(notes.join('；'))
    }
    window.addEventListener('kh-rag-status', listener)
    return () => window.removeEventListener('kh-rag-status', listener)
  }, [])

  const selectSession = (id?: string) => {
    setInput('')
    activeKey.current = id || 'new'
    historySequence.current++
    navigate(id ? '/chat?session=' + id : '/chat')
  }
  const refreshHistory = () => { setCompleted(null); setLocalTurn(turn => turn?.status === 'pending' ? turn : null); setHistoryRefresh(v => v + 1) }
  const visible = history.key === key ? history : { key, rows: [], loading: Boolean(sessionId), error: '' }
  const currentLocal = localTurn?.key === key ? localTurn : null
  const atCapacity = visible.rows.length >= 400
  useEffect(() => {
    if (!visible.loading && pinned.current) {
      if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current)
      scrollFrame.current = requestAnimationFrame(scrollBottom)
    }
    return () => {
      if (scrollFrame.current != null) cancelAnimationFrame(scrollFrame.current)
      scrollFrame.current = null; programmaticScroll.current = false
    }
  }, [visible.loading, visible.rows.length, currentLocal?.status, live.messages, scrollBottom])

  async function send(ragOnly = false) {
    const question = input.trim()
    if (!question || busy.current || visible.loading || visible.error || (!ragOnly && atCapacity)) return
    pin(true)
    const targetKey = key; const targetId = sessionId
    busy.current = true; pendingKey.current = targetKey; setSending(true); setStatus(''); setInput('')
    setLocalTurn({ key: targetKey, question, status: 'pending', ragOnly })
    try {
      if (ragOnly) {
        const hits = await aiApi.ragSearch(question, topK)
        if (mounted.current) setLocalTurn({ key: targetKey, question, status: 'temporary', ragOnly: true, answer: hits.length ? hits.map((hit, i) => '[' + (i + 1) + '] ' + hit.documentTitle + '\n' + hit.content.slice(0, 180)).join('\n\n') : '没有检索到相关资料。' })
      } else {
        savedSession.current = null; streamFailure.current = ''; stopped.current = false
        finishedMessage.current = null
        setInvalidated(false); live.setMessages([]); live.clearError()
        await live.sendMessage({ text: question }, { body: { sessionId: targetId, topK } })
        if (!mounted.current) return
        if (stopped.current && !savedSession.current) {
          setLocalTurn({ key: targetKey, question, status: 'stopped' })
          if (activeKey.current === targetKey) setInput(question)
          void loadSessions(); return
        }
        if (streamFailure.current || !savedSession.current) throw new Error(streamFailure.current || '回答未能确认完成，请刷新记录核对')
        if (finishedMessage.current) setCompleted({ key: savedSession.current, question, message: finishedMessage.current })
        setLocalTurn(null)
        void loadSessions()
        if (activeKey.current === targetKey && savedSession.current) {
          if (savedSession.current !== targetId) selectSession(savedSession.current)
          else setHistoryRefresh(value => value + 1)
        } else message.success('原会话的回答已完成，可从左侧查看')
      }
    } catch (error) {
      if (mounted.current) {
        setLocalTurn({ key: targetKey, question, status: 'failed', error: explain(error), ragOnly })
        if (activeKey.current === targetKey) setInput(question)
        void loadSessions()
      }
    } finally {
      busy.current = false; pendingKey.current = null
      if (mounted.current) setSending(false)
    }
  }
  async function createSession() {
    if (creating) return
    setCreating(true)
    try { const row = await aiApi.createSession(); selectSession(row.id); void loadSessions() }
    catch (error) { message.error(explain(error)) }
    finally { if (mounted.current) setCreating(false) }
  }
  async function removeSession(id: string) {
    try {
      const result = await aiApi.removeSession(id)
      if (result.pendingCleanup) {
        message.info('对话已删除；云端任务记忆清理仍待确认，跨会话偏好保留')
        setMemory(previous => previous ? { ...previous, pendingCleanup: result.pendingCleanup! } : previous)
      }
      if (activeKey.current === id) selectSession()
      setLocalTurn(turn => turn?.key === id ? null : turn)
      void loadSessions()
    } catch (error) { message.error(explain(error)) }
  }
  async function changeMemory(retry = false) {
    if (memoryBusy) return
    setMemoryBusy(true)
    try {
      const result = await (retry ? aiApi.retryMemoryCleanup() : aiApi.clearMemory())
      if (mounted.current) { setMemory(result); setMemoryError(''); message.info(result.message) }
    } catch (error) { if (mounted.current) setMemoryError(explain(error)) }
    finally { if (mounted.current) setMemoryBusy(false) }
  }

  return <div className="kh-page kh-chat-layout">
    <aside className="kh-chat-sessions">
      <Button aria-label="新对话" type="primary" icon={<PlusOutlined />} block onClick={() => void createSession()} loading={creating}>新对话</Button>
      <div className="kh-chat-session-heading"><span>最近会话</span><span>{total} 个会话</span></div>
      {listError && <Alert type="error" title={listError} action={<Button size="small" onClick={() => void loadSessions()}>重试</Button>} />}
      <div className="kh-chat-session-list">
        {!sessions.length && !listLoading && !listError && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有会话" />}
        {sessions.map(row => <div key={row.id} className={'kh-chat-session-item' + (row.id === sessionId ? ' active' : '')}>
          <button className="kh-session-select" onClick={() => selectSession(row.id)} aria-current={row.id === sessionId ? 'page' : undefined}>{row.title}</button>
          <div className="kh-chat-session-meta"><span>{formatTime(row.updatedAt)}</span><Space size={2}>
            <Button size="small" type="text" aria-label={'重命名 ' + row.title} icon={<EditOutlined />} onClick={() => { setRename(row); setTitle(row.title) }} />
            <Popconfirm title="永久删除这段对话和全部消息？" description="同时清理本会话的任务记忆；跨会话偏好保留，原知识库文档不受影响。" onConfirm={() => removeSession(row.id)}>
              <Button size="small" type="text" danger aria-label={'删除 ' + row.title} icon={<DeleteOutlined />} />
            </Popconfirm>
          </Space></div>
        </div>)}
        {sessions.length < total && <Button block onClick={() => void loadSessions(listPage + 1)} loading={listLoading}>加载更多</Button>}
        {listLoading && <Spin size="small" />}
      </div>
    </aside>
    <div className="kh-chat-main">
      <div className="kh-chat-heading"><Typography.Title level={4}>知识问答</Typography.Title>
        <Button aria-label="刷新记录" size="small" icon={<ReloadOutlined />} onClick={refreshHistory} disabled={visible.loading || currentLocal?.status === 'pending'}>刷新记录</Button></div>
      <div className="kh-chat-scope-bar">仅检索可见的已发布资料（公开、所属团队、本人）；结合文档与图谱，资料不足时重查或按需联网。近期对话支持追问，完整记录仍可查看；引用为当时快照。</div>
      {memory && <div className="kh-chat-memory-bar">
        <span className={'kh-chat-memory-state' + (memory.enabled ? ' is-enabled' : '')}>{memory.enabled ? '跨会话记忆已开启' : '跨会话记忆未开启，当前对话仍可连续追问'}</span>
        {(memory.enabled || memory.pendingCleanup > 0) && <Popconfirm title="清除我的长期记忆？" description="停止使用已有偏好和任务记忆，聊天记录保留；服务端清理可能稍后完成。" onConfirm={() => changeMemory()}>
          <Button size="small" loading={memoryBusy}>清除我的长期记忆</Button>
        </Popconfirm>}
        {memory.pendingCleanup > 0 && <><Typography.Text type="warning">服务端清理仍待确认</Typography.Text><Button size="small" disabled={!memory.enabled || memoryBusy} onClick={() => void changeMemory(true)}>重试服务端清理</Button></>}
      </div>}
      {memoryError && <Alert type="warning" title={'长期记忆状态暂不可用：' + memoryError} closable onClose={() => setMemoryError('')} />}
      {status && <Alert type="info" title={status} />}
      {atCapacity && <Alert type="info" title="这段对话已保存200轮，请新建对话继续提问。" />}
      {visible.error && <Alert type="error" title={visible.error} action={<Button onClick={refreshHistory}>重试</Button>} />}
      <div className="kh-chat-log-wrap">
      <div className="kh-chat-log" ref={logRef}
        onScroll={() => {
          const el = logRef.current
          if (el && !programmaticScroll.current) pin(el.scrollHeight - el.scrollTop - el.clientHeight < 48)
        }}
        onWheel={event => {
          const el = logRef.current
          if (event.deltaY < 0) { programmaticScroll.current = false; pin(false) }
          else if (el && el.scrollHeight - el.scrollTop - el.clientHeight - event.deltaY < 48) pin(true)
        }}
        onTouchStart={event => { touchY.current = event.touches[0]?.clientY ?? null }}
        onTouchMove={event => {
          const y = event.touches[0]?.clientY
          if (y != null && touchY.current != null && y > touchY.current + 6) { programmaticScroll.current = false; pin(false) }
          touchY.current = y ?? null
        }}>
        {visible.loading ? <Spin /> : !visible.rows.length && !currentLocal && !visible.error ? <div className="kh-chat-welcome">
          <div className="kh-chat-welcome-icon"><CommentOutlined /></div>
          <h3>输入问题开始对话</h3>
          <p>自动结合可见文档、知识图谱与上下文为你解答并标注来源</p>
          <div className="kh-chat-starters">{starterPrompts.map(prompt => <button type="button" key={prompt.topic} className="kh-chat-starter"
            disabled={sending || visible.loading || Boolean(visible.error)}
            onClick={() => { setInput(prompt.question); inputRef.current?.focus({ preventScroll: true }) }}>
            <span>{prompt.topic}</span><strong>{prompt.question}</strong>
          </button>)}</div>
        </div> : null}
        {historyToUIMessages(visible.rows).map((row, index) => {
          const local = completed?.key === key && index === visible.rows.length - 1 && row.role === 'assistant'
            && visible.rows[index - 1]?.content === completed.question
            && completed.message.parts.some(part => part.type === 'data-final' && part.data.answer === row.parts.filter(p => p.type === 'text').map(p => p.text).join(''))
            ? completed.message : row
          return <div key={row.id} className={'kh-bubble ' + row.role}>
            <ChatMessageParts messageId={row.id} parts={local.parts} role={row.role} />
          </div>
        })}
        {currentLocal && <><div className="kh-bubble user">{currentLocal.question}</div>
          {!currentLocal.ragOnly && !invalidated && live.messages.filter(row => row.role === 'assistant').map(row =>
            <div key={row.id} className="kh-bubble assistant"><ChatMessageParts messageId={row.id} parts={row.parts} role={row.role} showSources={currentLocal.status !== 'pending'} /></div>)}
          {currentLocal.status === 'pending' && <Spin size="small" />}
          {currentLocal.status === 'stopped' && <Typography.Text type="secondary">已停止</Typography.Text>}
          {currentLocal.status === 'failed' && <Alert type="error" title={currentLocal.error} description="请先刷新记录确认是否保存，再决定是否重新发送。" />}
          {currentLocal.answer && <div className="kh-bubble assistant">仅检索（不保存）：{'\n' + currentLocal.answer}</div>}
        </>}
      </div>
      {showJump && <Button className="kh-chat-jump" icon={<DownOutlined />} size="small" onClick={() => { pin(true); scrollBottom() }}>回到底部</Button>}
      </div>
      <div className="kh-chat-compose">
        <Input.TextArea ref={inputRef} variant="borderless" autoSize={{ minRows: 1, maxRows: 5 }} placeholder="例如：上线前如何做金丝雀验证？" value={input} disabled={sending || visible.loading || Boolean(visible.error)} maxLength={2000} onChange={event => setInput(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() }
          }} />
        <div className="kh-chat-compose-tools">
          <div className="kh-chat-compose-options">
            <span>参考资料</span><InputNumber aria-label="参考资料数量" size="small" min={1} max={10} precision={0} value={topK} onChange={value => setTopK(value ?? 5)} />
            <span className="kh-chat-keyboard-hint">Enter 发送 · Shift+Enter 换行</span>
          </div>
          <div className="kh-chat-compose-actions">
            <Button loading={sending} disabled={visible.loading || Boolean(visible.error)} onClick={() => void send(true)}>仅检索</Button>
            {sending && localTurn?.status === 'pending' && !localTurn.ragOnly
              ? <Button type="primary" onClick={() => { stopped.current = true; void live.stop() }}>停止</Button>
              : <Button type="primary" loading={sending} disabled={atCapacity || visible.loading || Boolean(visible.error)} onClick={() => void send()}>发送</Button>}
          </div>
        </div>
      </div>
    </div>
    <Modal title="重命名会话" open={Boolean(rename)} confirmLoading={renaming} onCancel={() => setRename(null)} onOk={async () => {
      if (!rename || !title.trim() || renaming) return
      setRenaming(true)
      try { await aiApi.renameSession(rename.id, title.trim()); setRename(null); void loadSessions() }
      catch (error) { message.error(explain(error)) }
      finally { setRenaming(false) }
    }}><Input aria-label="会话名称" maxLength={80} value={title} onChange={event => setTitle(event.target.value)} /></Modal>
  </div>
}
