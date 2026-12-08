import { FileTypeIcon } from '../components/FileTypeIcon'
import { useRequestScope } from '../components/useRequestScope'
import { useAuth } from '../auth'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Table, Tag, App as AntdApp } from 'antd'
import { documentApi, favoriteApi } from '../api'
import { ApiError } from '../api/client'
import type { DocumentItem } from '../types'
import { DOC_STATUS, formatTime, visibilityMeta } from '../utils'

export default function FavoritesPage() {
  const { message } = AntdApp.useApp()
  const user=useAuth(), guard=useRequestScope('FavoritesPage'+user?.userId)

  const navigate = useNavigate()
  const [items, setItems] = useState<DocumentItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const pageSize = 10
  const writeLock=useRef(false)
  const [busy,setBusy]=useState(false)

  async function load(nextPage = page) {
    const active=guard()
    try {
      const res = await favoriteApi.list(nextPage, pageSize)
      if (!active()) return
      setItems(res.items)
      setTotal(res.total)
      setPage(nextPage)
    } catch (error) {
      if(active()) message.error(error instanceof ApiError ? error.message : '加载失败')
    }
  }

  useEffect(() => {
    setItems([]); setTotal(0); void load(1)
  }, [user?.userId])

  return (
    <div className="kh-page">
      <h2 style={{ marginTop: 0 }}>我的收藏</h2>
      <Table
        scroll={{ x: 620 }}
        rowKey="id"
        dataSource={items}
        pagination={{ current: page, pageSize, total, onChange: (p) => void load(p) }}
        columns={[
          {
            title: '标题',
            dataIndex: 'title',
            render: (value: string, row: DocumentItem) => (
              <a className="kh-document-link" onClick={() => navigate(`/documents/${row.id}`)}><FileTypeIcon name={row.title} />{value}</a>
            ),
          },
          {
            title: '状态',
            dataIndex: 'status',
            width: 100,
            render: (s: number) => <Tag color={DOC_STATUS[s]?.color}>{DOC_STATUS[s]?.label}</Tag>,
          },
          {
            title: '可见性',
            width: 110,
            render: (_: unknown, row: DocumentItem) => {
              const vis = visibilityMeta(row)
              return <Tag color={vis.color}>{vis.label}</Tag>
            },
          },
          { title: '更新时间', dataIndex: 'updatedAt', width: 180, render: formatTime },
          {
            title: '操作',
            width: 100,
            render: (_: unknown, row: DocumentItem) => (
              <Button
                type="link"
                disabled={busy}
                onClick={async () => {
                  if(writeLock.current)return
                  writeLock.current=true;setBusy(true);const active=guard()
                  try {
                    await documentApi.toggleFavorite(row.id)
                    if(!active())return
                    message.success('已取消收藏')
                    void load()
                  } catch (error) {
                    if(active())message.error(error instanceof ApiError ? error.message : '操作失败')
                  } finally { writeLock.current=false;if(active())setBusy(false) }
                }}
              >
                取消收藏
              </Button>
            ),
          },
        ]}
      />
    </div>
  )
}
