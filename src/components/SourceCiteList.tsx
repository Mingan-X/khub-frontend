import {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { FileTypeIcon } from './FileTypeIcon'
import { safeWebUrl } from './chatUrls'

export interface CiteItem {
  kind?: 'graph'
  index?: number
  documentId: string
  documentTitle: string
  heading?: string | null
  excerpt?: string
}

export function citeAnchorId(scope: string, index: number | string) {
  return `kh-cite-${scope}-${index}`
}

export function focusCite(scope: string, index: number | string) {
  const el = document.getElementById(citeAnchorId(scope, index))
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  el.classList.remove('flash')
  void el.offsetWidth
  el.classList.add('flash')
}

/**
 * 引用卡片停在对话里，展示用到的块摘录。
 * 「查看原文」才开文档，避免点 [n] 就把问答冲掉。
 */
export function SourceCiteList({
  items,
  scope,
  activeIndex,
  onSelect,
}: {
  items: CiteItem[]
  scope: string
  activeIndex?: number | string | null
  onSelect?: (index: number | string) => void
}) {
  if (!items.length) return null
  return (
    <div className="kh-cite-list">
      <div className="kh-cite-list-title">引用来源 ({items.length})</div>
      <div className="kh-cite-rail">
        {items.map((s, i) => {
          const index = s.kind === 'graph' ? `G${s.index ?? i + 1}` : s.index ?? i + 1
          return (
            <div
              key={`${s.documentId}-${index}`}
              id={citeAnchorId(scope, index)}
              className={`kh-cite${activeIndex != null && String(activeIndex) === String(index) ? ' active' : ''}`}
              onClick={() => onSelect?.(index)}
            >
              <FileTypeIcon name={s.documentTitle} size={28} />
              <div className="kh-cite-body">
                <div className="kh-cite-title" title={s.documentTitle}>
                  [{index}] {s.kind === 'graph' ? '图谱抽取 · ' : ''}{s.documentTitle}
                </div>
                {s.heading ? (
                  <div className="kh-cite-heading" title={s.heading}>
                    {s.heading}
                  </div>
                ) : null}
                {s.excerpt ? (
                  <div className="kh-cite-meta" title={s.excerpt}>
                    {s.excerpt}
                  </div>
                ) : null}
                <Link
                  className="kh-cite-open"
                  to={`/documents/${s.documentId}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                >
                  查看原文
                </Link>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** 回答 Markdown + [n] 定位到本条消息的引用卡 */
export function AnswerMarkdown({
  text,
  sources,
  scope,
  onCite,
}: {
  text: string
  sources?: CiteItem[]
  scope: string
  onCite?: (index: number | string) => void
}) {
  const byIndex = new Map(
    (sources ?? []).filter((s) => s.index != null).map((s) => [s.kind === 'graph' ? `G${s.index}` : String(s.index), s]),
  )

  const handleCite = useCallback(
    (index: number | string) => {
      onCite?.(index)
      focusCite(scope, index)
    },
    [onCite, scope],
  )

  const wrap = (children: ReactNode) => injectCites(children, byIndex, handleCite)

  return (
    <div className="kh-md">
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => <p>{wrap(children)}</p>,
          li: ({ children }) => <li>{wrap(children)}</li>,
          strong: ({ children }) => <strong>{wrap(children)}</strong>,
          em: ({ children }) => <em>{wrap(children)}</em>,
          h1: ({ children }) => <h3>{wrap(children)}</h3>,
          h2: ({ children }) => <h3>{wrap(children)}</h3>,
          h3: ({ children }) => <h4>{wrap(children)}</h4>,
          h4: ({ children }) => <h4>{wrap(children)}</h4>,
          td: ({ children }) => <td>{wrap(children)}</td>,
          th: ({ children }) => <th>{wrap(children)}</th>,
          a: ({ href, children }) => safeWebUrl(href)
            ? <a href={safeWebUrl(href)} target="_blank" rel="noopener noreferrer">{children}</a>
            : <span>{children}</span>,
          img: ({ alt }) => <span>{alt ? `[图片：${alt}]` : '[图片]'}</span>,
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}

function injectCites(
  children: ReactNode,
  byIndex: Map<string, CiteItem>,
  onCite: (index: number | string) => void,
): ReactNode {
  return Children.map(children, (child, i) => {
    if (typeof child === 'string' || typeof child === 'number') {
      return (
        <CiteChips key={i} text={String(child)} byIndex={byIndex} onCite={onCite} />
      )
    }
    if (isValidElement<{ children?: ReactNode }>(child) && child.props.children != null) {
      return cloneElement(child, {
        children: injectCites(child.props.children, byIndex, onCite),
      })
    }
    return child
  })
}

function CiteChips({
  text,
  byIndex,
  onCite,
}: {
  text: string
  byIndex: Map<string, CiteItem>
  onCite: (index: number | string) => void
}) {
  const parts = text.split(/(\[G?\d+\])/)
  if (parts.length === 1) return text
  return (
    <>
      {parts.map((part, i) => {
        const match = part.match(/^\[(G?\d+)\]$/)
        if (!match) return <span key={i}>{part}</span>
        const index = match[1]
        if (!byIndex.has(String(index))) return <span key={i}>{part}</span>
        return (
          <button
            key={i}
            type="button"
            className="kh-cite-inline"
            title={index.startsWith('G') ? '查看本条使用的图谱来源' : '查看本条用到的资料块'}
            onClick={() => onCite(index)}
          >
            {part}
          </button>
        )
      })}
    </>
  )
}
