# 前端验证

```sh
pnpm lint
pnpm test
pnpm build
```

Playwright 默认使用本机 Chrome，启动本地 Vite 服务并拦截 API 返回受控响应。浏览器需事先安装；`PLAYWRIGHT_CHANNEL` 可指定已安装的兼容通道。

回归覆盖登录、文档操作、权限和团队可见性、会话隔离、流式执行过程、记忆状态、图谱引用、Markdown 清洗、评论、分享、版本和通知。截图与机器结果写入 `test-results/`，不提交到 Git。

`pnpm build` 同时执行 TypeScript 检查和生产打包。Docker CI 另验证 Nginx 配置和静态资源入口；受控浏览器测试不代表真实后端、模型供应商或生产数据操作已完成验收。

生产发布后应在授权测试身份下检查登录、文档浏览、搜索、图谱、问答与窄屏布局。涉及写入的场景使用限定数据，避免向真实用户发送评论或通知。
