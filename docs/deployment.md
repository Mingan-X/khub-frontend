# 部署

Dockerfile 使用 Node 构建静态资源，再复制到 Nginx 运行镜像。最终镜像只包含运行所需的静态资源和代理配置。

Nginx 监听 8080，代理 `/api` 到 `api:8000`，流式接口关闭代理缓冲。完整部署要求后端和前端处于可相互解析的容器网络，并由入口代理提供 HTTPS。

GitHub Actions 在 `main` 和 `ship-*` 标签构建、验证并发布带提交号的镜像，随后将摘要和完整提交号暂存到服务器。实际激活由后端仓库的 **Deploy selected release** 工作流选择前后端提交完成。

需要设置仓库 Secrets `KH_STAGE_KEY`，以及 Variables `KH_KNOWN_HOSTS`、`KH_SSH_HOST`。服务端仅接受限定镜像仓库与完整提交号。不要在构建参数或前端环境变量中注入服务端密钥。

具体发布、回滚和镜像保留协议见配套后端仓库 `deploy/single-host/README.md`。
