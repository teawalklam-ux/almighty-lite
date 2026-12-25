# 架构与扩展约定

## 分层

`工具注册表 → 分类/搜索/收藏 → 懒加载工具组件 → 浏览器处理或 NAS API`

- `src/lib/tools.ts`：工具 ID、中文说明、分类、路由、执行位置的单一注册表。
- `src/lib/video-transcode.ts`：浏览器内 MP4 参数，H.264 输出 yuv420p/AAC，尺寸限制只缩小且收为偶数。
- `src/lib/ffmpeg-local.ts`：按需加载同源 ESM FFmpeg 核心，任务互斥；取消、失败或离开工具页释放 Worker。`scripts/prepare-assets.mjs` 必须拷贝 ESM 资源，真实浏览器加载、解码及取消恢复由 `e2e/video-transcode.spec.mjs` 覆盖。
- `src/lib/watermark.ts`：图像与 PDF 共用的文字水印绘制与本机预设。
- `src/lib/collage.ts`：发票两联/九宫格拼版与 A4 PDF 导出。
- `src/lib/pdf-split.ts`：拆分 PDF 的页码范围解析。
- `src/lib/invoice.ts`：报销明细提取及 CSV/xlsx 导出。
- `src/components/ToolFrame.tsx`：统一标题、处理位置、注意事项、表单与结果状态。
- `src/lib/select-options.ts`：下拉选项的值与文案解析。
- `src/components/GlideSelect.tsx`：浏览器下拉，Blur Glide 打开与选项高亮。
- `src/components/ScrubNumberField.tsx`：拖拽微调数字，点击后输入。
- `src/components/ChoiceTabs.tsx`：二选一模式的展开图标页签。
- `src/tools`：文本、图像、PDF、媒体的实际功能。路由切换重建工具实例，避免前一个工具状态误用于后一个工具。
- `src/workers/background.worker.ts`：去背景模型推理，不阻塞主界面。
- `api/platform-state.mjs`：可信平台页面状态与图文原图列表提取；JSON 数据解析，不执行网页脚本。
- `api/resolver.mjs`：平台页面与 yt-dlp 适配。可用格式来自实际解析结果。
- `api/media-access.mjs`：单作品公开访问优先、显式登录态模式、错误分类和媒体地址单次刷新；`api/media-resolutions.mjs`：绑定作品链接与 Cookie 修订的短期内存解析记录，API 只返回随机编号。
- `api/jobs.mjs`：并发队列、文件交付、归档、取消、恢复和 60 分钟 TTL。
- `api/nas-export.mjs`：账号批量采集写入 NAS 个人文件夹；凭据只用于当次 SMB 会话。
- `api/engine.mjs`：引擎定位、Cookie 文件和浏览器同步口令。口令只用于写入。
- `api/cookie-jar.mjs`：Netscape Cookie 的筛选、`Set-Cookie` 写回和登录态是否临近过期。响应里不包含 Cookie 内容。
- `browser-extension/chrome`：从已登录浏览器读取当前平台 Cookie，并同步到拾光。也会记录已经加载的视频、音频和图片地址，送到下载队列。

## 添加工具

1. 在注册表添加唯一 ID、slug、中文标题、说明和 `local` 字段。
2. 在对应分类组件实现入口；所有按钮必须调用真实逻辑，不以延时和假进度模拟成功。
3. 本地工具输入不得发送 NAS；仅把工具 ID 加入收藏/最近使用。
4. 重任务使用 Worker 或可中断处理，给出下载模型、内存和网络错误反馈。
5. 添加实际输出测试（如图像尺寸、PDF 页数），而不只检查按钮存在。
6. 更新 README 功能表、许可表与验收记录。

## 设计约定

中文、桌面优先。深色炭灰与荧光绿为主色，浅色主题独立保证对比度；图像/PDF/文本可使用分类点缀色。边框清楚、圆角克制。常规悬停约 180ms，下拉面板的 Blur Glide 可到 360ms；尊重系统减少动画设置。普通工具采用参数与结果双栏；手机折为单列但不删功能。

## 已知边界

所有媒体任务共享当前 NAS 实例，没有多账号租户隔离。Cookie 是平台级配置。浏览器扩展按当前已登录页面刷新这份配置，平台响应里的新 Cookie 会写回同一文件。浏览器导航会销毁本地工具状态；进行中的 NAS 任务不会因页面关闭自动取消。任务 ID 及交付链接应视为临时私密信息。
