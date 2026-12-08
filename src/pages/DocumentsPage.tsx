import { CategorySelect } from '../components/CategorySelect'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Checkbox, Input, Select, Space, Table, Tag, Upload, App as AntdApp } from 'antd'
import { documentApi } from '../api'
import { ApiError } from '../api/client'
import type { DocumentItem } from '../types'
import { useAuth, getUser, subscribeAuth } from '../auth'
import { DOC_STATUS, can, canWriteDocument, publicationMessage, formatTime, visibilityMeta } from '../utils'
import { FileTypeIcon, fileTypeLabel } from '../components/FileTypeIcon'

export default function DocumentsPage({ mine = false }: { mine?: boolean }) {
  const { message } = AntdApp.useApp()
  const user = useAuth()
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [status, setStatus] = useState<number | undefined>()
  const [categoryId,setCategoryId] = useState<string | null>(null)
  const [mineOnly, setMineOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [items, setItems] = useState<DocumentItem[]>([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const uploadLock = useRef(false)
  const uploadEpoch = useRef(0)
  const mounted = useRef(false)
  const closePending = useRef<(() => void) | null>(null)
  useEffect(() => {
    mounted.current = true
    let identity = getUser()?.userId
    const unsubscribe = subscribeAuth(() => {
      const next = getUser()?.userId
      if (next !== identity) { uploadEpoch.current += 1; closePending.current?.() }
      identity = next
    })
    return () => { mounted.current = false; unsubscribe(); uploadEpoch.current += 1; closePending.current?.() }
  }, [])
  const pageSize = 10

  async function load(nextPage = page, filters = { title, status, categoryId, mineOnly }) {
    setLoading(true)
    try {
      const res = await documentApi.list({
        page: nextPage,
        pageSize,
        title: filters.title.trim() || undefined,
        status: filters.status,
        categoryId: filters.categoryId || undefined,
        mine: mine ? 1 : undefined,
        authorId: !mine && filters.mineOnly ? user?.userId : undefined,
      })
      setItems(res.items)
      setTotal(res.total)
      setPage(nextPage)
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(1)
  }, [])

  return (
    <div className="kh-page">
      <header className="kh-page-heading">
        <div className="kh-page-heading-copy">
          <h2>{mine ? '我的文档' : '可见文档'}</h2>
          <p className="kh-access-hint">可见文档包括自己写的、已发布的公开和所属团队文档。团队成员不会获得他人文档编辑权。</p>
        </div>
        {can(user, 'document:create') && <Space className="kh-page-heading-actions" wrap>
            <Upload
              showUploadList={false}
              disabled={uploading}
              accept=".pdf,.png,.jpg,.jpeg,.jp2,.webp,.gif,.bmp,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md"
              beforeUpload={async (file) => {
                if (uploadLock.current) return false
                const localText = /\.(txt|md)$/i.test(file.name)
                const limit = localText ? 4 : 200
                if (file.size > limit * 1024 * 1024) { message.error(`文件不能超过 ${limit} MiB`); return false }
                const form = new FormData()
                form.append('file', file)
                form.append('isPublic', 'false')
                uploadLock.current = true
                setUploading(true)
                const epoch = uploadEpoch.current
                const owner = getUser()?.userId
                const active = () => epoch === uploadEpoch.current && owner === getUser()?.userId
                const pending = message.loading('正在解析，请留在此页', 0)
                closePending.current = pending
                try {
                  const res = await documentApi.uploadParse(form)
                  if (active()) {
                    message.success('已解析为草稿')
                    navigate(`/documents/${res.documentId}`)
                  }
                } catch (error) {
                  if (active()) message.error(error instanceof ApiError ? error.message : '上传失败')
                } finally {
                  pending()
                  closePending.current = null
                  uploadLock.current = false
                  if (mounted.current) setUploading(false)
                }
                return false
              }}
            >
              <Button loading={uploading}>{uploading ? '解析中' : '上传解析'}</Button>
            </Upload>
          <Button type="primary" onClick={() => navigate('/documents/new')}>新建文档</Button>
        </Space>}
      </header>
      <div className="kh-document-filters">
        <CategorySelect value={categoryId} onChange={nextCategoryId => {
          setCategoryId(nextCategoryId)
          void load(1, { title, status, categoryId: nextCategoryId, mineOnly })
        }} />
        <Select
          aria-label="状态"
          allowClear
          placeholder="状态"
          className="kh-document-status"
          value={status}
          onChange={nextStatus => {
            setStatus(nextStatus)
            void load(1, { title, status: nextStatus, categoryId, mineOnly })
          }}
          options={Object.entries(DOC_STATUS).map(([k, v]) => ({ value: Number(k), label: v.label }))}
        />
        <Input allowClear placeholder="标题搜索" className="kh-document-query" value={title} onChange={e => setTitle(e.target.value)} onPressEnter={() => void load(1)} />
        {!mine && <Checkbox checked={mineOnly} onChange={e => setMineOnly(e.target.checked)}>仅我的</Checkbox>}
        <Button onClick={() => void load(1)}>查询</Button>
        <Button onClick={() => {
          setTitle(''); setStatus(undefined); setCategoryId(null); setMineOnly(false)
          void load(1, { title: '', status: undefined, categoryId: null, mineOnly: false })
        }}>重置</Button>
      </div>
      <Table
        scroll={{ x: 760 }}
        rowKey="id"
        loading={loading}
        dataSource={items}
        pagination={{ current: page, pageSize, total, onChange: (p) => void load(p) }}
        columns={[
          {
            title: '标题',
            dataIndex: 'title',
            render: (value: string, row: DocumentItem) => (
              <a
                onClick={() => navigate(`/documents/${row.id}`)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
              >
                <FileTypeIcon name={row.title} />
                {value}
              </a>
            ),
          },
          {
            title: '文件类型',
            dataIndex: 'title',
            width: 100,
            render: (title: string) => fileTypeLabel(title),
          },
          {
            title: '状态',
            dataIndex: 'status',
            width: 100,
            render: (s: number) => <Tag color={DOC_STATUS[s]?.color}>{DOC_STATUS[s]?.label}</Tag>,
          },
          {
            title: '可见性',
            dataIndex: 'isPublic',
            width: 80,
            render: (_: unknown, row: DocumentItem) => <Tag color={visibilityMeta(row).color}>{visibilityMeta(row).label}</Tag>,
          },
          { title: '分类', dataIndex: 'categoryName', render: (value: string | null) => value || '-' },
          { title: '更新时间', dataIndex: 'updatedAt', width: 180, render: formatTime },
          {
            title: '操作',
            width: 160,
            render: (_: unknown, row: DocumentItem) => (
              <Space>
                {canWriteDocument(user, row) && row.status !== 3 ? (
                  <a onClick={() => navigate(`/documents/${row.id}${row.status === 1 ? '' : '/edit'}`)}>{row.status === 1 ? '下架编辑' : '编辑'}</a>
                ) : null}
                {canWriteDocument(user, row) && row.status === 0 ? (
                  <a
                    onClick={async () => {
                      try {
                        const result = await documentApi.publish(row.id)
                        message.success(publicationMessage(result))
                        void load()
                      } catch (error) {
                        message.error(error instanceof ApiError ? error.message : '发布失败')
                      }
                    }}
                  >
                    发布
                  </a>
                ) : null}
              </Space>
            ),
          },
        ]}
      />
    </div>
  )
}
