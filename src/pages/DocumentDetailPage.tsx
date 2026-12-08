import DocumentEngagement from '../components/DocumentEngagement'
import { can } from '../utils'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert, App as AntdApp, Button, Empty, Form, Modal, Popconfirm, Space, Spin, Switch, Tag, Typography } from 'antd'
import { DocumentMarkdown } from '../components/DocumentMarkdown'
import { documentApi } from '../api'
import { ApiError } from '../api/client'
import type { DocumentItem } from '../types'
import { useAuth } from '../auth'
import { DOC_STATUS, canWriteDocument, publicationMessage, formatTime, visibilityMeta } from '../utils'
import { FileTypeIcon } from '../components/FileTypeIcon'
import { TeamSelect } from '../components/TeamScope'

export default function DocumentDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const user = useAuth()
  const { message } = AntdApp.useApp()
  const [doc, setDoc] = useState<DocumentItem | null>(null)
  const [loading, setLoading] = useState(true)
  const [scopeOpen, setScopeOpen] = useState(false)
  const [savingScope, setSavingScope] = useState(false)
  const [syncWarning, setSyncWarning] = useState('')
  const [scopeForm] = Form.useForm()

  async function load() {
    setLoading(true)
    try { setDoc(await documentApi.get(id)) }
    catch (error) { setDoc(null); message.error(error instanceof ApiError ? error.message : '加载失败') }
    finally { setLoading(false) }
  }

  useEffect(() => { void load() }, [id])

  if (loading) return <div className="kh-page kh-page-loading"><Spin size="large" /></div>
  if (!doc) return <div className="kh-page"><Empty description="文档不存在或你无权查看" /><Button onClick={() => navigate('/documents')}>返回列表</Button></div>

  const status = DOC_STATUS[doc.status]
  const visibility = visibilityMeta(doc)
  const showVersions = (user?.roles.includes('ROLE_ADMIN') || user?.userId === doc.authorId) && (can(user, 'document:list') || can(user, 'document:version'))
  const showUtilities = (canWriteDocument(user, doc) && doc.status !== 3) || showVersions
  const showWorkflow = canWriteDocument(user, doc) && (doc.status === 1 || doc.status === 0 || doc.status === 2)
  const showDanger = canWriteDocument(user, doc, 'document:delete')

  return <div className="kh-page kh-document-detail">
    <div className="kh-doc-topbar">
      <Button onClick={() => navigate('/documents')}>返回列表</Button>
      <Space className="kh-doc-actions" wrap>
        {showUtilities && <Space className="kh-doc-action-group kh-doc-action-utilities" wrap>
        {(canWriteDocument(user, doc) && doc.status !== 3) && <Button onClick={() => { scopeForm.setFieldsValue({ isPublic: doc.isPublic, teamId: doc.teamId || null }); setScopeOpen(true) }}>修改可见范围</Button>}
        {showVersions && <Button onClick={() => navigate(`/documents/${id}/versions`)}>历史版本</Button>}
        </Space>}
        {showWorkflow && <Space className={`kh-doc-action-group kh-doc-action-workflow${showUtilities ? ' is-separated' : ''}`} wrap>
        {canWriteDocument(user, doc) && doc.status === 1 && <Button onClick={async () => {
          try { await documentApi.archive(id); message.success('已归档'); await load() }
          catch (error) { message.error(error instanceof ApiError ? error.message : '归档失败') }
        }}>归档</Button>}
        {canWriteDocument(user, doc) && doc.status === 1 && <Button onClick={async () => {
          try { await documentApi.saveDraft(id); message.success('已下架为草稿'); navigate(`/documents/${id}/edit`) }
          catch (error) { message.error(error instanceof ApiError ? error.message : '操作失败') }
        }}>下架编辑</Button>}
        {canWriteDocument(user, doc) && (doc.status === 0 || doc.status === 2) && <Button onClick={() => navigate(`/documents/${id}/edit`)}>编辑</Button>}
        {canWriteDocument(user, doc) && (doc.status === 0 || doc.status === 2) && <Button type="primary" onClick={async () => {
          try { const result = await documentApi.publish(id); message.success(publicationMessage(result)); await load() }
          catch (error) { message.error(error instanceof ApiError ? error.message : '发布失败') }
        }}>发布</Button>}
        </Space>}
        {showDanger && <Space className={`kh-doc-action-group kh-doc-action-danger${showUtilities || showWorkflow ? ' is-separated' : ''}`} wrap>
        {canWriteDocument(user, doc, 'document:delete') && <Popconfirm title="确认删除该文档？" onConfirm={async () => {
          try { await documentApi.remove(id); message.success('已删除'); navigate('/documents') }
          catch (error) { message.error(error instanceof ApiError ? error.message : '删除失败') }
        }}><Button danger>删除</Button></Popconfirm>}
        </Space>}
      </Space>
    </div>

    <header className="kh-doc-hero">
      <Typography.Title level={2} className="kh-doc-title"><FileTypeIcon name={doc.title} size={30} /><span>{doc.title}</span></Typography.Title>
      <Space className="kh-doc-metadata" wrap>
        <Tag color={status?.color}>{status?.label}</Tag><Tag color={visibility.color}>{visibility.label}</Tag>
        {doc.categoryName && <Tag>{doc.categoryName}</Tag>}
        {(doc.tags || '').split(/[,，]/).map(tag => tag.trim()).filter(Boolean).map(tag => <Tag key={tag} className="kh-doc-tag">{tag}</Tag>)}
        <span className="kh-doc-updated">更新于 {formatTime(doc.updatedAt)}</span>
      </Space>
    </header>
    {syncWarning && <Alert type="warning" title={syncWarning} style={{ marginTop: 12 }} />}
    <Modal title="修改可见范围" open={scopeOpen} confirmLoading={savingScope} onCancel={() => setScopeOpen(false)} onOk={() => scopeForm.submit()}>
      <p>仅修改谁能读取，正文和发布状态保持。公开开启时，所属团队不会限制读取范围。</p>
      <Form form={scopeForm} layout="vertical" onFinish={async values => {
        if (savingScope) return
        setSavingScope(true)
        try {
          const result = await documentApi.update(id, { isPublic: values.isPublic, teamId: values.teamId || null })
          setSyncWarning(Object.values(result.visibilitySync || {}).includes('unconfirmed') ? '可见范围已保存，部分检索更新未确认；可再次保存同一范围重试同步。' : '')
          setScopeOpen(false); message.success('可见范围已更新'); await load()
        } catch (error) { message.error(error instanceof ApiError ? error.message : '修改失败') }
        finally { setSavingScope(false) }
      }}>
        <Form.Item name="isPublic" label="公开" valuePropName="checked"><Switch /></Form.Item>
        <Form.Item name="teamId" label="所属团队"><TeamSelect currentId={doc.teamId} /></Form.Item>
      </Form>
    </Modal>
    <main className="kh-doc-reading">
      {doc.summary && <div className="kh-doc-summary">{doc.summary}</div>}
      <DocumentMarkdown content={doc.content || ''} />
    </main>
    <DocumentEngagement key={id + ':' + user?.userId} doc={doc} onChange={setDoc} />
  </div>
}
