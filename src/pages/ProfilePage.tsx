import { useEffect, useState } from 'react'
import { Button, Card, Col, Form, Input, Row, Statistic, Alert, message } from 'antd'
import { userApi } from '../api'
import { ApiError } from '../api/client'
import type { UserStats } from '../types'
import { MyTeams } from '../components/TeamScope'
import { clearAuth, updateUser, useAuth } from '../auth'

export default function ProfilePage() {
  const user = useAuth()
  const [stats, setStats] = useState<UserStats | null>(null)
  const [pendingEmail, setPendingEmail] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [profileForm] = Form.useForm()
  const [pwdForm] = Form.useForm()

  useEffect(() => {
    userApi.stats().then(setStats).catch(() => undefined)
    profileForm.setFieldsValue({
      realName: user?.realName,
      email: user?.email,
    })
  }, [user, profileForm])

  return (
    <div className="kh-page">
      <Row gutter={16}>
        <Col span={8}>
          <Statistic title="我的文档" value={stats?.documentCount ?? 0} />
        </Col>
        <Col span={8}>
          <Statistic title="浏览" value={stats?.viewCount ?? 0} />
        </Col>
        <Col span={8}>
          <Statistic title="点赞" value={stats?.likeCount ?? 0} />
        </Col>
      </Row>
      <Card title="资料" style={{ marginTop: 24 }}>
        <div style={{ marginBottom: 16 }}>所在团队：<MyTeams /></div>
        {pendingEmail && <Alert type="info" showIcon title={"请到 " + pendingEmail + " 查收验证邮件，确认前继续使用原邮箱。"} style={{ marginBottom: 16 }} />}
        <Form
          form={profileForm}
          layout="vertical"
          style={{ maxWidth: 420 }}
          onFinish={async (values: { realName?: string; email?: string; currentPassword?: string }) => {
            if (saving || !user) return
            const nextEmail = values.email?.trim().toLowerCase() || null
            const emailChanged = nextEmail !== (user.email || null)
            if (emailChanged && !values.currentPassword) { message.error('变更邮箱请填写当前密码'); return }
            setSaving(true)
            try {
              const result = await userApi.updateMe({ realName: values.realName || null,
                ...(emailChanged ? { email: nextEmail, currentPassword: values.currentPassword } : {}) })
              setPendingEmail(result.pendingEmail || null)
              profileForm.setFieldValue('currentPassword', '')
              if (emailChanged && !nextEmail) { clearAuth(); message.success('邮箱已清空，请重新登录'); return }
              updateUser({ ...user, realName: result.realName, email: result.email, avatar: result.avatar })
              message.success(result.pendingEmail ? '验证邮件已发送' : '资料已更新')
            } catch (error) {
              message.error(error instanceof ApiError ? error.message : '更新失败')
            } finally { setSaving(false) }
          }}
        >
          <Form.Item label="用户名">
            <Input disabled value={user?.username} />
          </Form.Item>
          <Form.Item name="realName" label="姓名">
            <Input />
          </Form.Item>
          <Form.Item name="email" label="邮箱" rules={[{ type: 'email' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="currentPassword" label="当前密码（变更邮箱时填写）"><Input.Password autoComplete="current-password" /></Form.Item>
          <Button type="primary" htmlType="submit" loading={saving}>
            保存资料
          </Button>
        </Form>
      </Card>
      <Card title="修改密码" style={{ marginTop: 16 }}>
        <Form
          form={pwdForm}
          layout="vertical"
          style={{ maxWidth: 420 }}
          onFinish={async (values: { oldPassword: string; newPassword: string }) => {
            try {
              await userApi.changePassword(values.oldPassword, values.newPassword)
              pwdForm.resetFields()
              clearAuth()
              message.success('密码已修改，请重新登录')
            } catch (error) {
              message.error(error instanceof ApiError ? error.message : '修改失败')
            }
          }}
        >
          <Form.Item name="oldPassword" label="原密码" rules={[{ required: true }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item name="newPassword" label="新密码" rules={[{ required: true, min: 12, max: 128 }]}>
            <Input.Password />
          </Form.Item>
          <Button type="primary" htmlType="submit">
            修改密码
          </Button>
        </Form>
      </Card>
    </div>
  )
}
