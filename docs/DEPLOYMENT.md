# Docker / NAS 部署

Almighty Lite 可用已发布的多架构镜像，或从源码本地构建。默认端口 `4174`，数据保存在独立命名卷中。

## 使用已发布镜像

1. 下载 Release 中的 `almighty-lite-docker-deploy.zip`，或直接使用仓库里的 `docker-compose.yml` 与 `.env.example`。
2. 如需改端口或数据目录，复制 `.env.example` 为 `.env`，不要提交 `.env`。
3. 启动：

```bash
docker compose pull
docker compose up -d
docker compose logs --tail=80
docker compose ps
```

4. 打开 `http://<主机地址>:4174`。`/api/health` 应返回下载引擎状态。
5. 通过界面导入自己的 Cookie。不要把 Cookie、密码或 `.env` 放进镜像或仓库。

公开镜像：`ghcr.io/teawalklam-ux/almighty-lite`。

## 从源码构建

```bash
docker compose up -d --build
```

网络受限、无法拉取 yt-dlp 时，可改用 `Dockerfile.nas`：先把可信的 yt-dlp 二进制放到 `vendor/yt-dlp`，再执行：

```bash
DOCKERFILE=Dockerfile.nas docker compose up -d --build
```

预装 OCR 与去背景模型：

```bash
docker compose exec almighty-lite npm run setup:models
```

浏览器仍在本机推理，不会把待处理图片上传到服务器。模型下载需要外网。

## 更新与回滚

更新前记录当前镜像 ID，并为旧镜像加上本地回滚标签。保留数据卷后再拉取或重建。出问题时把 Compose 的 `image` 改回旧标签，并使用 `docker compose up -d --no-build`。

`docker compose down` 只停止本项目。不要加 `-v`，否则会删除含 Cookie、任务状态和模型缓存的数据卷。

## 保留与权限

- 下载完成、失败或取消后默认 60 分钟清理。
- 重启会把进行中的任务标为失败；未过期的已完成文件可以继续下载。
- Cookie 保存在数据卷中，直到手动删除或删除数据卷。
- 容器以 `node` 用户运行，数据卷需要 UID 1000 可写。
- 保存到 NAS 个人文件夹依赖镜像内的 `smbclient`，以及 `NAS_SMB_HOST` / `NAS_SMB_SHARE`。不要把 NAS 密码写入 Compose 或 `.env`。
- 仅在可信私有网络使用。不要在没有认证的情况下把服务暴露到公网。
