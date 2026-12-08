import { BrandLogo } from '../components/BrandLogo'
import { useEffect, useState } from 'react'
import { Alert, Button, Card, Form, Input, Spin, Tag } from 'antd'
import { useParams } from 'react-router-dom'
import { shareApi } from '../api'
import { DocumentMarkdown } from '../components/DocumentMarkdown'
import type { ShareDocument } from '../types'
import { useRequestScope } from '../components/useRequestScope'

export default function SharePage() {
  const { code = '' } = useParams(), guard = useRequestScope(code)
  const [state, setState] = useState<{ code: string; loading: boolean; password: boolean; doc?: ShareDocument; error?: string }>({ code, loading: true, password: false })
  useEffect(() => {
    const active = guard(); setState({ code, loading: true, password: false })
    const meta = document.createElement('meta'); meta.name = 'referrer'; meta.content = 'no-referrer'; document.head.append(meta)
    shareApi.preview(code).then(async preview => { const doc = preview.needPassword ? undefined : await shareApi.access(code); if (active()) setState({ code, loading: false, password: preview.needPassword, doc }) }).catch(e => { if (active()) setState({ code, loading: false, password: false, error: e.message }) })
    return () => meta.remove()
  }, [code])
  const current = state.code === code ? state : { code, loading: true, password: false }
  if (current.doc) return <div className="kh-share-page">
    <header className="kh-share-brand"><BrandLogo size={26} /><strong>Knowledge Hub</strong><Tag>文档分享</Tag></header>
    <article className="kh-share-reading">
      <h1>{current.doc.title}</h1>
      {current.doc.summary && <div className="kh-doc-summary">{current.doc.summary}</div>}
      <hr />
      <DocumentMarkdown content={current.doc.content} />
    </article>
  </div>
  return <div className="kh-login kh-share-locked"><Card className="kh-share-access"><BrandLogo size={32} /><h1>文档分享</h1>
    {current.loading && <div className="kh-share-loading" role="status"><Spin /><span>正在打开文档…</span></div>}
    {current.error && <Alert role="alert" type="error" title={current.error} />}
    {current.password && <Form layout="vertical" onFinish={async values => { const active = guard(); setState(prev => ({ ...prev, loading: true })); try { const doc = await shareApi.access(code, values.password); if (active()) setState({ code, loading: false, password: true, doc }) } catch (e) { if (active()) setState({ code, loading: false, password: true, error: (e as Error).message }) } }}>
      <Form.Item name="password" label="访问密码" rules={[{ required: true }]}><Input.Password maxLength={32} /></Form.Item><Button type="primary" block htmlType="submit" loading={current.loading}>打开文档</Button>
    </Form>}
  </Card></div>
}
