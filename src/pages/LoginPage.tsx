import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LockOutlined, UserOutlined } from '@ant-design/icons'
import { App as AntdApp, Button, Card, Form, Input } from 'antd'
import { authApi } from '../api'
import { ApiError } from '../api/client'
import { setAuth } from '../auth'
import { BrandLogo } from '../components/BrandLogo'

export default function LoginPage() {
  const navigate = useNavigate()
  const { message } = AntdApp.useApp()
  const [loading, setLoading] = useState(false)

  return (
    <div className="kh-login">
      <Card className="kh-login-card">
        <div className="kh-login-title">
          <BrandLogo size={40} />
          <h1>Knowledge Hub</h1>
          <p>登录后使用文档、检索、问答与图谱</p>
          <div className="kh-login-capabilities" aria-label="知识库能力">
            <span>团队知识协作</span><span>AI 辅助探索</span>
          </div>
        </div>
        <Form
          layout="vertical"
          onFinish={async (values: { username: string; password: string }) => {
            setLoading(true)
            try {
              const result = await authApi.login(values.username, values.password)
              setAuth({
                accessToken: result.accessToken,
                refreshToken: result.refreshToken,
                user: result.userInfo,
              })
              navigate('/dashboard', { replace: true })
            } catch (error) {
              message.error(error instanceof ApiError ? error.message : '登录失败')
            } finally {
              setLoading(false)
            }
          }}
        >
          <Form.Item name="username" label="用户名" rules={[{ required: true }]}>
            <Input size="large" prefix={<UserOutlined />} placeholder="用户名" autoComplete="username" />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true }]}>
            <Input.Password size="large" prefix={<LockOutlined />} placeholder="密码" autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" size="large" block loading={loading}>
            登录
          </Button>
        </Form>
      </Card>
    </div>
  )
}
