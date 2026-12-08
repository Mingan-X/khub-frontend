import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ConfigProvider, App as AntdApp } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import App from './App.tsx'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#1677ff',
          colorInfo: '#1677ff',
          colorBgLayout: '#f5f7fa',
          colorBgContainer: '#ffffff',
          colorBorderSecondary: '#eaecf0',
          colorText: '#1d2939',
          colorTextSecondary: '#667085',
          borderRadius: 8,
          borderRadiusLG: 12,
          borderRadiusSM: 6,
        },
        // 统一组件层次，业务页只需表达各自的内容与交互。
        components: {
          Layout: { headerBg: 'rgba(255, 255, 255, 0.92)', siderBg: '#ffffff' },
          Card: { headerFontSize: 15 },
          Table: { headerBg: '#f8fafc', headerColor: '#475467' },
          Menu: { itemBorderRadius: 8 },
        },
      }}
    >
      <AntdApp>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AntdApp>
    </ConfigProvider>
  </StrictMode>,
)
