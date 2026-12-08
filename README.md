# Knowledge Hub · Web

企业知识管理与智能问答的 Web 工作台。基于 React 和 TypeScript，对接 Knowledge Hub Python API。

## 功能

- 文档列表、分类、上传、Markdown 编辑、审核、版本查看与恢复。
- 全文检索、知识图谱可视化、带引用和执行过程的流式问答。
- 会话管理、长期记忆状态、团队和用户权限管理。
- 点赞收藏、评论、通知和匿名文档分享。
- 桌面与窄屏布局、数学公式与 HTML 表格渲染、异步请求取消及会话隔离。

## 技术组成

React、TypeScript、Vite、Ant Design、React Router、ECharts、AI SDK、React Markdown 和 Playwright。准确版本以 `package.json` 与 `pnpm-lock.yaml` 为准。

## 本地运行

要求 Node.js 22.12 或更高版本；`.nvmrc` 固定推荐版本，项目使用 pnpm 11.21.0。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

开发地址：`http://127.0.0.1:5173`。`/api` 默认代理到 `http://127.0.0.1:8000`；可通过 `.env` 的 `BACKEND_PROXY_TARGET` 指定后端。

Windows 可用 `./scripts/dev.ps1 -Task dev`，脚本只为当前进程选择兼容的 Node 环境。

## 构建与验证

```sh
pnpm lint
pnpm test
pnpm build
```

默认测试使用 Playwright 和受控 HTTP 响应，不依赖生产账号。默认浏览器通道为本机 Chrome；详细要求见 [测试说明](docs/testing.md)。构建产物输出到 `dist/`，不纳入 Git。

```sh
docker build -t knowledge-hub-frontend:local .
```

容器通过 Nginx 在 8080 端口提供静态资源，并将 `/api` 转发到同一容器网络的 `api:8000`。部署时须配置对应后端服务。

- [界面架构与接口约定](docs/architecture.md)
- [测试说明](docs/testing.md)
- [部署说明](docs/deployment.md)

权限控制由后端最终执行；前端菜单和按钮状态只用于交互。Markdown 内容经过清洗。Token 使用浏览器存储，生产部署应配置 HTTPS 和合适的内容安全策略。

[验证记录](docs/verification.md)
