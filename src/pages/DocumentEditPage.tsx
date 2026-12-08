import { CategorySelect } from '../components/CategorySelect'
import { useEffect, useRef, useState } from 'react'
import { App as AntdApp, Alert, Button, Col, Form, Input, Row, Segmented, Spin, Switch, Tag } from 'antd'
import { ArrowLeftOutlined, BoldOutlined, CodeOutlined, FontSizeOutlined, FunctionOutlined, TableOutlined } from '@ant-design/icons'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { useNavigate, useParams } from 'react-router-dom'
import { documentApi } from '../api'
import { ApiError } from '../api/client'
import { useAuth } from '../auth'
import type { DocumentItem } from '../types'
import { canWriteDocument, editableContent } from '../utils'
import { TeamSelect } from '../components/TeamScope'
import { DocumentMarkdown } from '../components/DocumentMarkdown'

type DocumentValues = { title?: string; summary?: string | null; tags?: string | null; isPublic?: boolean; teamId?: string | null; categoryId?: string | null; content?: string }
type EditorMode = 'edit' | 'split' | 'preview'
const initialValues = { isPublic: false, content: '' }
// Empty optional fields and cleared selects have the same persisted value.
const snapshot = (values: DocumentValues) => JSON.stringify([
  values.title || '', values.summary || '', values.tags || '', Boolean(values.isPublic),
  values.teamId || null, values.categoryId || null, values.content || '',
])
const markdownTools = [
  { label: '二级标题', icon: <FontSizeOutlined />, before: '## ', text: '二级标题', after: '\n', block: true },
  { label: '粗体', icon: <BoldOutlined />, before: '**', text: '粗体文字', after: '**', block: false },
  { label: '代码块', icon: <CodeOutlined />, before: '```text\n', text: '代码内容', after: '\n```\n', block: true },
  { label: '引用', icon: <span aria-hidden="true">❞</span>, before: '> ', text: '引用内容', after: '\n', block: true },
  { label: '表格', icon: <TableOutlined />, before: '', text: '| 标题 | 内容 |\n| --- | --- |\n| 项目 | 说明 |', after: '\n', block: true },
  { label: '公式块', icon: <FunctionOutlined />, before: '$$\n', text: 'E = mc^2', after: '\n$$\n', block: true },
]

export default function DocumentEditPage() {
  const { id } = useParams()
  const isNew = !id
  const navigate = useNavigate()
  const user = useAuth()
  const { message, modal } = AntdApp.useApp()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(!isNew)
  const [blocked, setBlocked] = useState('')
  const [saving, setSaving] = useState(false)
  const [currentCategory,setCurrentCategory] = useState<string | null>(null)
  const [currentTeam, setCurrentTeam] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const baseline = useRef(snapshot(initialValues))
  const contentRef = useRef<TextAreaRef>(null)
  const [mode, setMode] = useState<EditorMode>(() => window.innerWidth < 960 ? 'edit' : 'split')
  const liveContent: string = Form.useWatch('content', form) || ''
  const liveTags: string = Form.useWatch('tags', form) || ''
  const tags = [...new Set(liveTags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean))]

  const updateDirty = () => setDirty(snapshot(form.getFieldsValue(true)) !== baseline.current)
  const setField = (name: 'content' | 'tags', value: string) => {
    form.setFieldValue(name, value)
    updateDirty()
  }
  const leave = (back = false) => {
    const go = () => { if (back) navigate(id ? `/documents/${id}` : '/documents'); else navigate(-1) }
    if (dirty) modal.confirm({ title: '放弃未保存的修改？', content: '离开后，本次修改将不会保存。', okText: '放弃修改', cancelText: '继续编辑', onOk: go })
    else go()
  }
  const insertMarkdown = (tool: typeof markdownTools[number]) => {
    const content: string = form.getFieldValue('content') || ''
    const textarea = contentRef.current?.resizableTextArea?.textArea
    const start = mode === 'preview' ? content.length : textarea?.selectionStart ?? content.length
    const end = mode === 'preview' ? start : textarea?.selectionEnd ?? start
    const selection = content.slice(start, end) || tool.text
    const prefix = tool.block && start > 0 && content[start - 1] !== '\n' ? '\n\n' : ''
    const insertion = prefix + tool.before + selection + tool.after
    setField('content', content.slice(0, start) + insertion + content.slice(end))
    if (mode === 'preview') setMode('edit')
    requestAnimationFrame(() => {
      contentRef.current?.focus({ preventScroll: true })
      const selectionStart = start + prefix.length + tool.before.length
      contentRef.current?.resizableTextArea?.textArea.setSelectionRange(selectionStart, selectionStart + selection.length)
    })
  }

  useEffect(() => {
    if (!dirty || saving) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty, saving])

  useEffect(() => {
    if (!id) return
    let active = true
    documentApi.get(id).then((doc: DocumentItem) => {
      if (!active) return
      setCurrentTeam(doc.teamId || null)
      setCurrentCategory(doc.categoryId || null)
      if (!canWriteDocument(user, doc)) setBlocked('你只能编辑自己的文档，管理员除外。')
      else if (doc.status === 1) setBlocked('请先在文档详情中下架为草稿，再编辑。')
      else if (doc.status === 3) setBlocked('文档正在审核，请等待审核完成。')
      const values = { title: doc.title, categoryId: doc.categoryId || null, summary: doc.summary, tags: doc.tags, isPublic: doc.isPublic, teamId: doc.teamId || null, content: editableContent(doc) }
      baseline.current = snapshot(values)
      form.setFieldsValue(values)
      setDirty(false)
    }).catch((error) => {
      if (!active) return
      setBlocked('文档无法加载，请返回列表重试。')
      message.error(error instanceof ApiError ? error.message : '加载失败')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id, form, user, message])

  if (loading) return <div className="kh-page kh-page-loading"><Spin size="large" /></div>
  if (blocked) return <div className="kh-page"><Alert type="warning" title={blocked} /><Button onClick={() => navigate(id ? `/documents/${id}` : '/documents')} style={{ marginTop: 16 }}>返回文档</Button></div>

  return <div className="kh-page kh-document-editor">
    <header className="kh-editor-header">
      <div className="kh-editor-heading">
        <Button type="text" aria-label="返回文档" icon={<ArrowLeftOutlined />} disabled={saving} onClick={() => leave(true)} />
        <h2>{isNew ? '新建文档' : '编辑文档'}</h2>
        {dirty && <Tag className="kh-editor-dirty" bordered={false}>未保存修改</Tag>}
      </div>
      <div className="kh-editor-actions">
        <Button disabled={saving} onClick={() => leave()}>取消</Button>
        <Button type="primary" htmlType="submit" form="kh-document-form" loading={saving}>保存</Button>
      </div>
    </header>
    <p className="kh-access-hint">发布后：公开面向所有登录用户；不公开时可选择所属团队；都不选则仅自己可见。管理角色保留管理读取权限。</p>
    <Form id="kh-document-form" form={form} layout="vertical" initialValues={initialValues} onValuesChange={updateDirty} onFinishFailed={() => { if (mode === 'preview') setMode('edit') }} onFinish={async (values: { title: string; summary?: string; tags?: string; isPublic: boolean; teamId?: string | null; categoryId?: string | null; content: string }) => {
      if (saving) return
      setSaving(true)
      try {
        if (isNew) {
          const created = await documentApi.create({ title: values.title, categoryId: values.categoryId || null, content: values.content, summary: values.summary || null, tags: values.tags || null, isPublic: values.isPublic, teamId: values.teamId || null, status: 0 })
          setDirty(false); message.success('已保存为草稿'); navigate(`/documents/${created.id}`)
        } else if (id) {
          await documentApi.update(id, { title: values.title, categoryId: values.categoryId || null, content: values.content, summary: values.summary || null, tags: values.tags || null, isPublic: values.isPublic, teamId: values.teamId || null })
          setDirty(false); message.success('已保存'); navigate(`/documents/${id}`)
        }
      } catch (error) { message.error(error instanceof ApiError ? error.message : '保存失败') }
      finally { setSaving(false) }
    }}>
      <div className="kh-editor-metadata">
        <Row gutter={[16, 0]}>
          <Col xs={24} lg={16}><Form.Item name="title" label="标题" rules={[{ required: true }]}><Input maxLength={255} /></Form.Item></Col>
          <Col xs={24} lg={8}><Form.Item name="categoryId" label="分类"><CategorySelect currentId={currentCategory} /></Form.Item></Col>
        </Row>
        <Row gutter={[16, 0]}>
          <Col xs={24} md={10}>
            <Form.Item name="tags" label="标签" extra={tags.length ? <div className="kh-editor-tags">{tags.map(tag => <Tag key={tag} closable onClose={event => { event.preventDefault(); setField('tags', tags.filter(value => value !== tag).join(',')) }}>{tag}</Tag>)}</div> : undefined}><Input placeholder="逗号分隔，如 SOP,发布" /></Form.Item>
          </Col>
          <Col xs={8} md={4}><Form.Item name="isPublic" label="公开" valuePropName="checked"><Switch /></Form.Item></Col>
          <Col xs={16} md={10}><Form.Item name="teamId" label="所属团队" extra="公开开启时，团队不会限制读取范围；团队成员只读，不获得编辑权。"><TeamSelect currentId={currentTeam} /></Form.Item></Col>
        </Row>
        <Row gutter={[16, 0]}><Col xs={24}><Form.Item name="summary" label="摘要"><Input.TextArea rows={2} maxLength={1000} /></Form.Item></Col></Row>
      </div>
      <section className="kh-editor-workbench" aria-label="Markdown 编辑器">
        <div className="kh-editor-toolbar">
          <div className="kh-editor-tools" role="group" aria-label="Markdown 快捷插入">
            {markdownTools.map(tool => <Button key={tool.label} type="text" size="small" icon={tool.icon} onMouseDown={event => event.preventDefault()} onClick={() => insertMarkdown(tool)}>{tool.label}</Button>)}
            <span className="kh-editor-count">{liveContent.length} 字符</span>
          </div>
          <Segmented aria-label="编辑器视图" value={mode} onChange={value => setMode(value as EditorMode)} options={[{ label: '编辑', value: 'edit' }, { label: '分屏', value: 'split' }, { label: '预览', value: 'preview' }]} />
        </div>
        <div className={`kh-editor-panes kh-editor-mode-${mode}`}>
          <div className="kh-editor-input-pane">
            <Form.Item name="content" label="正文（Markdown）" rules={[{ required: true }]}><Input.TextArea ref={contentRef} className="kh-editor-source" rows={18} spellCheck={false} /></Form.Item>
          </div>
          {mode !== 'edit' && <section className="kh-editor-preview" aria-label="正文预览">
            <div className="kh-editor-pane-label">实时预览</div>
            {liveContent ? <DocumentMarkdown content={liveContent || ''} /> : <p className="kh-editor-placeholder">在左侧输入 Markdown、HTML 表格或 LaTeX 公式，此处实时预览渲染效果</p>}
          </section>}
        </div>
      </section>
    </Form>
  </div>
}
