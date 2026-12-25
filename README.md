<p align="center">
  <img src="./assets/readme/hero.png" width="100%" alt="Almighty Lite 拾光工作台：27 个本地与 NAS 工具，覆盖图像、PDF、文本和媒体采集">
</p>

# Almighty Lite · 拾光工作台

把图像、PDF、文本和媒体采集收进同一个中文工作台。常用处理留在浏览器本地完成；需要下载引擎时，可在本机、Docker 或 NAS 上运行。

自有代码使用 [MIT 许可证](LICENSE)。第三方软件、模型和媒体内容仍适用各自许可；本项目不授予媒体内容版权。

## 界面一览

<p align="center">
  <img src="./assets/readme/screenshot-home.png" width="100%" alt="拾光工作台首页，展示分类导航和工具入口">
</p>

<p align="center">
  <img src="./assets/readme/screenshot-qr.png" width="49%" alt="二维码工具在浏览器本地生成 PNG">
  <img src="./assets/readme/screenshot-image.png" width="49%" alt="图像压缩工具的本地处理界面">
</p>

## 快速开始

三种安装方式任选其一。默认入口是 `http://127.0.0.1:4174`。

### 1. Windows / macOS 桌面安装包

从 [GitHub Releases](https://github.com/teawalklam-ux/almighty-lite/releases) 下载：

- Windows：`Almighty-Lite-Setup-*-x64.exe`
- macOS Apple Silicon：`Almighty-Lite-*-arm64.dmg`
- macOS Intel：`Almighty-Lite-*-x64.dmg`

安装后打开「拾光工作台」。应用会在本机回环地址启动服务，数据写到系统用户目录。当前公开构建未做 Apple 公证或 Windows 代码签名，系统可能提示未知开发者，按系统说明允许打开即可。

### 2. Docker / NAS

已发布镜像：`ghcr.io/teawalklam-ux/almighty-lite`

```bash
# 也可先下载 Release 中的 almighty-lite-docker-deploy.zip
docker compose pull
docker compose up -d
```

浏览器打开 `http://<主机地址>:4174`。数据保存在命名卷 `almighty-lite-data`。不要执行 `docker compose down -v`，否则会删除 Cookie、任务和模型缓存。完整步骤见 [Docker / NAS 部署](docs/DEPLOYMENT.md)。

从源码构建镜像：

```bash
docker compose up -d --build
```

### 3. 源码本地运行

需要 Node.js 22 或以上。

```bash
git clone https://github.com/teawalklam-ux/almighty-lite.git
cd almighty-lite
npm ci --ignore-scripts
npm run setup:engine
npm run build
npm start
```

开发时可把最后两步换成 `npm run dev`。服务默认只监听 `127.0.0.1`。需要局域网访问时设置 `HOST=0.0.0.0`，不要为此开放路由器公网端口。

媒体采集需要 yt-dlp 和 FFmpeg。`--ignore-scripts` 会跳过可选的 `ffmpeg-static` 下载，此时请自行安装 FFmpeg 并设置 `FFMPEG_PATH`，或直接使用已包含引擎的 Docker 镜像。

## 能做什么

共 27 个工具入口。侧边分类、搜索、收藏、最近使用和深浅主题都是中文界面。

| 分类 | 工具 | 处理位置 |
| --- | --- | --- |
| 视频 | 作品媒体采集、账号批量采集 | 本机或 NAS 服务端 |
| 视频 | 保留画质转码、H.264 转码 | 浏览器本地 |
| 图像 | 压缩、尺寸、裁剪旋转、格式转换、文字水印、发票拼版 | 浏览器本地 |
| 图像 | 中英文 OCR、AI 去背景 | 浏览器 Worker，首次下载模型 |
| PDF | 合并、拆分、整理、压缩、转图片、图片转 PDF、文字水印、发票报销表 | 浏览器本地 |
| 文本 | 二维码、Base64、URL 编解码、文本清理、字数统计、链接去跟踪、文件哈希 | 浏览器本地 |

图像、PDF 和文本工具不会把用户文件上传到服务器。媒体采集、任务队列、Cookie 和显式 NAS 导出才会使用服务端。

## 媒体采集说明

- 可粘贴完整分享文案，系统会提取第一个受支持链接，并安全展开常见短链。
- 哔哩哔哩、抖音、小红书的公开作品会先尝试无 Cookie 解析；失败后再导入 Netscape 格式 `cookies.txt`。
- Instagram、快手、微博按 Beta 提供。账号批量采集目前支持抖音、小红书和 Instagram。
- 有效 Cookie 只用于当前账号有权访问的内容。本项目不包含 DRM 破解或绕过付费验证。

## 隐私与部署边界

- 单个实例按平台共用 Cookie，不按访问者隔离。只应部署在可信环境。
- Cookie 等同登录凭据，不要截图、分享或放进仓库。
- 临时下载默认保留 60 分钟。
- 当前没有多用户登录和公网认证，不要直接暴露到公网。

更多边界见 [安全说明](SECURITY.md) 和 [媒体访问与下载](docs/MEDIA-ACCESS.md)。

## 许可证

[MIT](LICENSE)。依赖、模型和参考项目见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
