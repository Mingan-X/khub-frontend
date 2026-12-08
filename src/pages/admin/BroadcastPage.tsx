import { useEffect, useRef, useState } from 'react'
import { Button, Form, Input, Select, Radio, Modal, message } from 'antd'
import { notificationApi, userApi } from '../../api'
import type { UserVO } from '../../types'
import { useRequestScope } from '../../components/useRequestScope'
import { useAuth } from '../../auth'

export default function BroadcastPage() {
  const user = useAuth(), guard = useRequestScope('broadcast:' + user?.userId)
  const [users, setUsers] = useState<UserVO[]>([]), [page, setPage] = useState(1), [more, setMore] = useState(true), [busy, setBusy] = useState(false)
  const writeLock=useRef(false)
  const [form] = Form.useForm(), scope = Form.useWatch('scope', form)
  async function load(next: number) { const active = guard(); try { const result = await userApi.page({ page: next, pageSize: 100, status: 1 }); if (active()) { setUsers(prev => next === 1 ? result.items : [...prev, ...result.items]); setPage(next); setMore(next * 100 < result.total) } } catch (e) { if (active()) message.error((e as Error).message) } }
  useEffect(() => { void load(1) }, [user?.userId])
  async function send(values: { title: string; content: string; scope: 'selected' | 'all'; userIds?: string[] }) { if (writeLock.current) return; writeLock.current=true; const active = guard(); setBusy(true); try { const result = await notificationApi.broadcast({ ...values, userIds: values.scope === 'all' ? [] : values.userIds }); if (active()) { message.success(`已发送给${result.count}人`); form.resetFields(); window.dispatchEvent(new Event('kh-notifications')) } } catch (e) { if (active()) message.error((e as Error).message) } finally { writeLock.current=false; if (active()) setBusy(false) } }
  return <div className="kh-page"><h2>发送站内通知</h2><p>单次最多500人。默认发送给指定用户，空选择不会发送给全体。</p>
    <Form form={form} initialValues={{ scope: 'selected' }} layout="vertical" onFinish={values => values.scope === 'all' ? Modal.confirm({ title: '向所有启用用户发送这条通知？', content: values.title, onOk: () => send(values) }) : send(values)}>
      <Form.Item name="title" label="标题" rules={[{ required: true }]}><Input maxLength={100} /></Form.Item><Form.Item name="content" label="内容" rules={[{ required: true }]}><Input.TextArea maxLength={2000} rows={5} /></Form.Item>
      <Form.Item name="scope" label="发送范围"><Radio.Group options={[{ value: 'selected', label: '指定收件人' }, { value: 'all', label: '全体启用用户' }]} /></Form.Item>
      {scope !== 'all' && <><Form.Item name="userIds" label="接收人" rules={[{ required: true, type: 'array', min: 1 }]}><Select mode="multiple" showSearch optionFilterProp="label" options={users.map(u => ({ value: u.id, label: u.realName || u.username }))} /></Form.Item>{more && <Button onClick={() => void load(page + 1)}>加载更多用户</Button>}</>}
      <Button htmlType="submit" type="primary" loading={busy}>发送</Button>
    </Form>
  </div>
}
