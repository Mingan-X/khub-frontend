import { CategorySelect } from '../components/CategorySelect'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ClockCircleOutlined,
  FolderOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { Button, Empty, Input, Pagination, Space, Spin, Tag, App as AntdApp } from 'antd'
import { searchApi } from '../api'
import { ApiError } from '../api/client'
import type { SearchHit } from '../types'
import { DOC_STATUS, formatTime, safeHighlight, escapeHtml, visibilityMeta } from '../utils'
import { FileTypeIcon } from '../components/FileTypeIcon'

export default function SearchPage() {
  const { message } = AntdApp.useApp()
  const navigate = useNavigate()
  const [keyword, setKeyword] = useState('')
  const [categoryId, setCategoryId] = useState<string>()
  const [page, setPage] = useState(1)
  const [pageSize] = useState(10)
  const [total, setTotal] = useState(0)
  const [items, setItems] = useState<SearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const [elapsed, setElapsed] = useState<number | null>(null)

  async function runSearch(nextPage = 1) {
    const q = keyword.trim()
    if (!q) {
      message.warning('请输入关键词')
      return
    }
    setLoading(true)
    const started = performance.now()
    try {
      const res = await searchApi.search({
        keyword: q,
        page: nextPage,
        pageSize,
        categoryId: categoryId || undefined,
      })
      setItems(res.items)
      setTotal(res.total)
      setPage(nextPage)
      setElapsed((performance.now() - started) / 1000)
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '搜索失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="kh-page">
      <p className="kh-access-hint">只检索当前有权限的已发布文档：公开、所属团队和本人文档。</p>
      <div className="kh-search-bar">
        <Input
          size="large"
          allowClear
          prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
          placeholder="输入关键词，检索已发布文档全文"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onPressEnter={() => void runSearch(1)}
        />
        <Button type="primary" size="large" loading={loading} onClick={() => void runSearch(1)}>
          搜索
        </Button>
      </div>
      <div className="kh-filters">
        <CategorySelect value={categoryId} onChange={v => setCategoryId(v || undefined)} />

        <Tag color="success">已发布</Tag>
        <Button
          onClick={() => {
            setCategoryId(undefined)
          }}
        >
          清空
        </Button>
      </div>

      {elapsed !== null ? (
        <div className="kh-result-meta">
          <span>
            找到 {total} 条结果（用时 {elapsed.toFixed(2)} 秒）
          </span>
          <span>相关度排序</span>
        </div>
      ) : null}

      {elapsed === null && !loading && <div className="kh-search-guide">
        <span className="kh-search-guide-icon" aria-hidden="true"><SearchOutlined /></span>
        <h3>从一个关键词开始</h3>
        <p>支持标题、摘要与正文高亮检索，可按分类缩小范围。</p>
      </div>}
      {loading && <div className="kh-search-loading" role="status"><Spin size="small" /><span>正在检索文档…</span></div>}
      {!loading && !items.length && elapsed !== null ? <Empty description="没有匹配的已发布文档" /> : null}

      {items.map((hit) => {
        const titleHtml = hit.highlight.title[0] || escapeHtml(hit.title)
        const snippet =
          hit.highlight.content[0] || hit.highlight.summary[0] || escapeHtml(hit.summary || '')
        const statusMeta = hit.status != null ? DOC_STATUS[hit.status] : undefined
        return (
          <div className="kh-hit" key={hit.id}>
            <div className="kh-hit-icon">
              <FileTypeIcon name={hit.title} size={28} />
            </div>
            <div className="kh-hit-body">
              <a
                className="kh-hit-title"
                href={`/documents/${hit.id}`}
                onClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); navigate(`/documents/${hit.id}`) } }}
                dangerouslySetInnerHTML={{ __html: safeHighlight(titleHtml) }}
              />
              {snippet ? (
                <div
                  className="kh-hit-snippet"
                  dangerouslySetInnerHTML={{ __html: safeHighlight(snippet) }}
                />
              ) : null}
              <div className="kh-hit-meta">
                <span>
                  <FolderOutlined /> 来自文档库
                </span>
                <span>
                  <ClockCircleOutlined /> 发布时间: {formatTime(hit.publishTime)}
                </span>
                {statusMeta ? <Tag color={statusMeta.color}>{statusMeta.label}</Tag> : null}<Tag color={visibilityMeta(hit).color}>{visibilityMeta(hit).label}</Tag>
                <Space size={4} wrap>
                  {(hit.tags || '')
                    .split(/[,，]/)
                    .map((t) => t.trim())
                    .filter(Boolean)
                    .map((t) => (
                      <Tag key={t}>{t}</Tag>
                    ))}
                </Space>
              </div>
            </div>
          </div>
        )
      })}

      {total > pageSize ? (
        <div style={{ marginTop: 16, textAlign: 'right' }}>
          <Pagination
            current={page}
            pageSize={pageSize}
            total={total}
            onChange={(p) => void runSearch(p)}
          />
        </div>
      ) : null}
    </div>
  )
}
