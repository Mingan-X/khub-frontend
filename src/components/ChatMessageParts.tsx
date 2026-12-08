import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getToolName, isToolUIPart } from 'ai'
import type { UIMessage } from 'ai'
import { CheckOutlined, CopyOutlined, FileSearchOutlined, SearchOutlined } from '@ant-design/icons'
import { App as AntdApp } from 'antd'
import { AnswerMarkdown, SourceCiteList } from './SourceCiteList'
import type { ChatSource } from '../types'
import { graphView, type GraphPart } from './chatGraph'
const ForceGraph = lazy(() => import('./ForceGraph'))

type IntentPart = {
  intent: 'chitchat' | 'profile' | 'kb' | 'web' | 'kb_then_web'
  label: string; query: string; allowRetrieve: boolean; allowWeb: boolean; webAvailable: boolean; allowGraph?: boolean; graphQueries?: string[]; graphAvailable?: boolean
}
type EvalPart = {
  ok: boolean; reason: 'ok' | 'retried_ok' | 'empty' | 'retried_empty' | 'irrelevant' | 'retried_irrelevant' | 'unchecked' | 'retried_unchecked' | 'error'
  text: string; retried: boolean; query: string; retryQuery?: string
}
import { safeWebUrl } from './chatUrls'

export type RetrieveHit = {
  index: number
  documentId: string
  documentTitle: string
  heading: string | null
}

export type KhUIMessage = UIMessage<
  unknown,
  {
    graph: GraphPart
    intent: IntentPart
    eval: EvalPart
    status: { stage: string; text: string }
    'reasoning-label': { label: 'reasoning' | 'summary' }
    sources: ChatSource[]
    retrieve: { query: string; items: RetrieveHit[] }
    session: { sessionId: string }
    saved: { sessionId: string }
    final: { answer: string }
    failure: { stage: string; text: string }
    'memory-notice': { text: string }
    rag: { mode: string; rerank: string; stale: number }
  }
>

type WebSearchHit = {
  title: string
  url: string
  snippet: string
  siteName?: string
}

type WebSearchResult = {
  query: string
  items: WebSearchHit[]
  error?: string
}

export function sourcesFromParts(parts: KhUIMessage['parts']): ChatSource[] {
  for (const part of parts) {
    if (part.type === 'data-sources' && Array.isArray(part.data)) {
      return part.data
    }
  }
  return []
}

/** 只保留回答里实际标了 [n] 的资料，避免无关召回也占引用区 */
export function citedSources(sources: ChatSource[], answer: string): ChatSource[] {
  const used = new Set(
    [...answer.matchAll(/\[(G?\d+)\]/g)].map((m) => m[1]),
  )
  if (!used.size) return []
  return sources.filter((s) => used.has(s.kind === 'graph' ? `G${s.index}` : String(s.index)))
}

export function textFromParts(parts: KhUIMessage['parts']): string {
  const final = parts.findLast(part => part.type === 'data-final')
  if (final?.type === 'data-final') return final.data.answer
  return parts
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text)
    .join('')
}

export function historyToUIMessages(
  rows: Array<{
    id: string
    role: 'user' | 'assistant'
    content: string
    sources?: ChatSource[] | null
  }>,
): KhUIMessage[] {
  return rows.map((row) => {
    if (row.role === 'user') {
      return {
        id: row.id,
        role: 'user',
        parts: [{ type: 'text', text: row.content }],
      }
    }
    const parts: KhUIMessage['parts'] = []
    if (row.sources?.length) {
      parts.push({ type: 'data-sources', data: row.sources })
    }
    parts.push({ type: 'text', text: row.content })
    return { id: row.id, role: 'assistant', parts }
  })
}

export function ChatMessageParts({
  messageId,
  parts,
  role,
  showSources = true,
}: {
  messageId: string
  parts: KhUIMessage['parts']
  role: KhUIMessage['role']
  showSources?: boolean
}) {
  const answerText = textFromParts(parts)
  const sources = citedSources(sourcesFromParts(parts), answerText)
  const { message } = AntdApp.useApp()
  const [activeCite, setActiveCite] = useState<number | string | null>(null)
  const [copied, setCopied] = useState(false)
  const texts = [{ type: 'text' as const, text: answerText }].filter(part => part.text)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1500)
    return () => window.clearTimeout(timer)
  }, [copied])

  if (role === 'user') {
    return (
      <>
        {texts.map((part, i) =>
          part.type === 'text' ? (
            <div key={i} className="kh-bubble-text">
              {part.text}
            </div>
          ) : null,
        )}
      </>
    )
  }

  const hasRetrieve = parts.some((part) => part.type === 'data-retrieve' || (isToolUIPart(part) && getToolName(part) === 'retrieve_knowledge'))

  return (
    <>
      {renderProcessParts(parts, hasRetrieve)}
      {texts.map((part, i) =>
        part.type === 'text' ? (
          <div key={`text-${i}`} className="kh-bubble-md">
            <AnswerMarkdown
              text={part.text}
              sources={sources}
              scope={messageId}
              onCite={setActiveCite}
            />
          </div>
        ) : null,
      )}
      {role === 'assistant' && answerText.trim() && <div className="kh-bubble-toolbar">
        <button type="button" className={`kh-copy-btn${copied ? ' is-copied' : ''}`}
          aria-label={copied ? '已复制回答' : '复制回答'} title={copied ? '已复制' : '复制回答'}
          onClick={async () => {
            try { await navigator.clipboard.writeText(answerText); setCopied(true) }
            catch { message.error('复制失败，请重试或手动选择回答复制') }
          }}>
          {copied ? <CheckOutlined /> : <CopyOutlined />}
        </button>
      </div>}
      {showSources && sources.length ? (
        <SourceCiteList
          items={sources}
          scope={messageId}
          activeIndex={activeCite}
          onSelect={setActiveCite}
        />
      ) : null}
    </>
  )
}

function renderProcessParts(parts: KhUIMessage['parts'], hasRetrieve: boolean) {
  const nodes: ReactNode[] = []
  let reasoningBuf: string[] = []
  let reasoningStreaming = false
  let thinkKey = 0

  const flushReasoning = () => {
    if (!reasoningBuf.length) return
    nodes.push(
      <ThinkBlock
        key={`think-${thinkKey}`}
        text={reasoningBuf.join('\n\n')}
        streaming={reasoningStreaming}
        summary={parts.some(part => part.type === 'data-reasoning-label' && part.data.label === 'summary')}
      />,
    )
    thinkKey += 1
    reasoningBuf = []
    reasoningStreaming = false
  }

  parts.forEach((part, i) => {
    if (part.type === 'reasoning') {
      const text = 'text' in part && typeof part.text === 'string' ? part.text : ''
      if (text) reasoningBuf.push(text)
      if ('state' in part && part.state === 'streaming') reasoningStreaming = true
      return
    }

    flushReasoning()

    if (
      part.type === 'step-start' ||
      part.type === 'data-session' ||
      part.type === 'data-sources' ||
      part.type === 'source-document' ||
      part.type === 'text'
    ) {
      return
    }

    if (part.type === 'data-status') {
      if (part.data.stage === 'generate') return
      if (part.data.stage === 'retrieve' && hasRetrieve) return
      if (part.data.stage === 'intent' && parts.some(p => p.type === 'data-intent')) return
      nodes.push(
        <div key={i} className="kh-chat-status">
          {part.data.stage === 'rewrite' && parts.some(p => p.type === 'data-rag') ? '已完成问题理解' : part.data.text}
        </div>,
      )
      return
    }

    if (part.type === 'data-intent') {
      nodes.push(<TraceStep key={i} kind="intent" title="意图识别" tone="info">
        <strong>{part.data.label}</strong>
        {part.data.allowRetrieve && <div className="kh-trace-query">建议检索词：{part.data.query}</div>}
        {Boolean(part.data.graphQueries?.length) && <div className="kh-trace-meta">图谱词：{part.data.graphQueries!.join(' / ')}</div>}
        <div className="kh-trace-meta">{[
          part.data.allowRetrieve ? '知识库' : '',
          part.data.allowGraph ? '知识图谱' : '',
          part.data.allowWeb ? (part.data.webAvailable ? '公开信息搜索' : '联网未启用') : '',
        ].filter(Boolean).join(' / ') || '依据当前对话与个人偏好回应'}</div>
      </TraceStep>)
      return
    }
    if (part.type === 'data-eval') {
      const unchecked = part.data.reason.endsWith('unchecked')
      const failed = part.data.reason === 'error'
      nodes.push(<TraceStep key={i} kind="eval" title="检索评估" tone={unchecked ? 'warn' : part.data.ok ? 'ok' : 'failed'}>
        <strong>{unchecked ? '评估未完成' : failed ? '检索失败' : part.data.ok ? '切题' : '资料不足'}</strong>
        <div>{part.data.text}</div>
        <div className="kh-trace-meta">{part.data.retried ? '再次检索：' : '检索词：'}{part.data.retryQuery || part.data.query}</div>
      </TraceStep>)
      return
    }
    if (isToolUIPart(part) && ['retrieve_knowledge', 'rewrite_query'].includes(getToolName(part))) {
      nodes.push(<KnowledgeToolCard key={i} name={getToolName(part)} part={part} />)
      return
    }

    if (part.type === 'data-retrieve') {
      nodes.push(<RetrieveCard key={i} query={part.data.query} items={part.data.items} />)
      return
    }

    if (part.type === 'data-graph') {
      if (!parts.some(p => isToolUIPart(p) && getToolName(p) === 'retrieve_graph')) nodes.push(<GraphCard key={i} data={part.data} />)
      return
    }
    if (isToolUIPart(part) && getToolName(part) === 'retrieve_graph') {
      const result = parseToolPayload(part.output)
      const pending = part.state === 'input-streaming' || part.state === 'input-available'
      nodes.push(<GraphCard key={i} data={result as GraphPart | null} pending={pending} error={part.state === 'output-error' ? part.errorText : undefined} />)
      return
    }

    if (part.type === 'source-url' && safeWebUrl(part.url)) {
      nodes.push(
        <a
          key={i}
          className="kh-web-link"
          href={safeWebUrl(part.url)}
          target="_blank"
          rel="noreferrer"
        >
          {part.title || part.url}
        </a>,
      )
      return
    }

    if (isToolUIPart(part) && getToolName(part) === 'web_search') {
      nodes.push(<WebSearchCard key={i} part={part} />)
    }
  })

  flushReasoning()
  return nodes.length ? <div className="kh-trace">{nodes}</div> : null
}

function TraceStep({ kind, title, tone, children }: { kind: string; title: string; tone: string; children: ReactNode }) {
  return <section className={`kh-trace-step kh-trace-${kind} ${tone}`} aria-label={title}>
    <div className="kh-trace-label">{title}</div><div className="kh-trace-content">{children}</div>
  </section>
}


function GraphCard({ data, pending = false, error }: { data: GraphPart | null; pending?: boolean; error?: string }) {
  const view = useMemo(() => graphView(data), [data])
  const ok = data?.status === 'ok'
  return <TraceStep kind="graph" title="知识图谱" tone={pending ? 'pending' : ok ? 'info' : 'warn'}>
    <strong>{pending ? '正在检索知识图谱…' : error || data?.text || '图谱未返回有效结果'}</strong>
    {data?.query && <div className="kh-trace-meta">实体词：{data.query}</div>}
    {data?.truncated && <div className="kh-trace-meta">已达到本轮图谱范围上限，展示结果不代表全部关系。</div>}
    {!pending && ok && view.nodes.length > 0 && <details open className="kh-chat-graph-details">
      <summary>{data!.entities.length} 个实体 · 查看关系图</summary>
      <div className="kh-chat-graph-canvas"><Suspense fallback={<span>正在加载关系图…</span>}><ForceGraph nodes={view.nodes} edges={view.edges} compact /></Suspense></div>
      <ul className="kh-graph-facts">{data!.relations.map((r, i) => <li key={i}>{r.source} → {r.target}（{r.relation}）</li>)}</ul>
      <div className="kh-trace-meta">图谱为资料抽取结果，制度条款仍以原文为准。</div>
    </details>}
  </TraceStep>
}

function KnowledgeToolCard({ name, part }: { name: string; part: { state: string; input?: unknown; output?: unknown; errorText?: string } }) {
  const pending = part.state === 'input-streaming' || part.state === 'input-available'
  const result = parseToolPayload(part.output)
  const input = asRecord(part.input)
  const failed = part.state === 'output-error' || typeof result?.error === 'string'
  const rewrite = name === 'rewrite_query'
  const query = typeof result?.query === 'string' ? result.query : typeof input.query === 'string' ? input.query : ''
  const items = Array.isArray(result?.items) ? result.items.filter((item): item is RetrieveHit =>
    Boolean(item && typeof item === 'object' && typeof item.documentTitle === 'string' && typeof item.documentId === 'string' && typeof item.index === 'number')) : []
  const title = rewrite ? '改写检索词' : '知识库检索'
  return <TraceStep kind={rewrite ? 'rewrite' : 'kb'} title={title} tone={pending ? 'pending' : failed ? 'failed' : rewrite && result?.exhausted ? 'warn' : 'info'}>
    <strong>{pending ? `正在${title}…` : failed ? `${title}失败` : rewrite ? result?.exhausted ? '无法生成不同检索词' : '已改写检索词' : items.length ? '已检索可见文档' : '没有可用于作答的资料'}</strong>
    {rewrite && typeof result?.previousQuery === 'string' && <div className="kh-trace-meta">上次：{result.previousQuery}</div>}
    {query && <div className="kh-trace-query">{query}</div>}
    {!pending && !failed && items.length > 0 && <details><summary>{items.length} 条参考资料</summary>
      <ol>{items.map(hit => <li key={`${hit.documentId}-${hit.index}`}>{hit.documentTitle}{hit.heading ? ` / ${hit.heading}` : ''}</li>)}</ol>
    </details>}
    {failed && <div className="kh-web-err">{part.errorText || String(result?.error || '本次处理未完成')}</div>}
  </TraceStep>
}

function RetrieveCard({
  query,
  items,
}: {
  query: string
  items: RetrieveHit[]
}) {
  const count = items.length
  const label = count ? '已检索可见知识库' : '未检索到你有权限的相关资料'

  return (
    <details className="kh-web">
      <summary>
        <FileSearchOutlined />
        <span className="kh-web-label">{label}</span>
        {query ? <span className="kh-web-q">{query}</span> : null}
        {count ? <span className="kh-web-n">{count}</span> : null}
      </summary>
      {count ? (
        <ul className="kh-web-list">
          {items.map((hit) => (
            <li key={`${hit.documentId}-${hit.index}`}>
              [{hit.index}] {hit.documentTitle}
              {hit.heading ? ` / ${hit.heading}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  )
}

function ThinkBlock({ text, streaming, summary }: { text: string; streaming?: boolean; summary?: boolean }) {
  return (
    <details className="kh-think" open>
      <summary>{streaming ? '思考中…' : summary ? '思考摘要' : '思考过程'}</summary>
      <div className="kh-think-body">{text}</div>
    </details>
  )
}

function WebSearchCard({
  part,
}: {
  part: {
    state: string
    input?: unknown
    output?: unknown
    errorText?: string
  }
}) {
  const input = asRecord(part.input)
  const query = typeof input.query === 'string' ? input.query : ''
  const pending = part.state === 'input-streaming' || part.state === 'input-available'
  const output = asWebSearchResult(part.output)
  const failed = part.state === 'output-error' || Boolean(output?.error)
  const count = output?.items?.length ?? 0
  const label = pending ? '正在搜索' : failed ? '搜索失败' : '已搜索'

  return (
    <details className={`kh-web${pending ? ' pending' : ''}${failed ? ' failed' : ''}`}>
      <summary>
        <SearchOutlined />
        <span className="kh-web-label">{label}</span>
        {query ? <span className="kh-web-q">{query}</span> : null}
        {!pending && count ? <span className="kh-web-n">{count}</span> : null}
      </summary>
      {failed ? (
        <div className="kh-web-err">{output?.error || part.errorText}</div>
      ) : count ? (
        <ul className="kh-web-list">
          {output?.items.map((hit) => (
            <li key={hit.url}>
              <a href={safeWebUrl(hit.url)} target="_blank" rel="noopener noreferrer">
                {hit.title}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  )
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object') return value as Record<string, unknown>
  return {}
}

function asWebSearchResult(value: unknown): WebSearchResult | null {
  const rec = parseToolPayload(value)
  if (!rec) return null
  return {
    query: typeof rec.query === 'string' ? rec.query : '',
    items: Array.isArray(rec.items) ? rec.items.filter((item): item is WebSearchHit =>
      Boolean(item && typeof item === 'object' && typeof item.title === 'string' && safeWebUrl(item.url))) : [],
    error: typeof rec.error === 'string' ? rec.error : undefined,
  }
}

/** LangChain tool 结果经常是 JSON 字符串或带 content 的消息对象 */
function parseToolPayload(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      return parseToolPayload(JSON.parse(value))
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object') return null
  const rec = value as Record<string, unknown>
  if (typeof rec.content === 'string') {
    const nested = parseToolPayload(rec.content)
    if (nested) return nested
  }
  return rec
}
