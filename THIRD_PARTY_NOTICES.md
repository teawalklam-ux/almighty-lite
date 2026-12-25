# 第三方组件、模型与设计来源

Almighty Lite 自有代码使用 MIT；下列组件保留各自版权与许可证。精确 JS 版本以 `package-lock.json` 为准，npm 安装包中的 LICENSE/NOTICE 不应在再分发时移除。

| 项目 | 用途 | 许可 |
| --- | --- | --- |
| [React](https://github.com/facebook/react)、[React Router](https://github.com/remix-run/react-router) | UI 与路由 | MIT |
| [Vite](https://github.com/vitejs/vite) | 构建与开发 | MIT |
| [TypeScript](https://github.com/microsoft/TypeScript) | 类型检查 | Apache-2.0 |
| [Lucide](https://github.com/lucide-icons/lucide) | 界面图标 | ISC |
| [node-qrcode](https://github.com/soldair/node-qrcode) | 二维码 PNG/SVG | MIT |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | PDF 编辑与生成 | MIT |
| [PDF.js](https://github.com/mozilla/pdf.js) | PDF 渲染 | Apache-2.0 |
| [JSZip](https://github.com/Stuk/jszip) | 浏览器 ZIP | MIT（双许可中的 MIT 选项） |
| [archiver](https://github.com/archiverjs/node-archiver) | 服务端 ZIP | MIT |
| [browser-image-compression](https://github.com/Donaldcwl/browser-image-compression) | 图像压缩 | MIT |
| [Tesseract.js](https://github.com/naptha/tesseract.js) / [Tesseract](https://github.com/tesseract-ocr/tesseract) | OCR 与语言模型 | Apache-2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | 浏览器模型推理 | MIT |
| [dotenv](https://github.com/motdotla/dotenv) | 服务端环境配置 | BSD-2-Clause |
| [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) | 可选本地二进制定位 | 包 MIT；FFmpeg 二进制许可另计 |
| [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) `@ffmpeg/core` | 浏览器内视频转码。JS 封装为 MIT，单线程 core 为 GPL-2.0-or-later，同源加载，不并入自有 MIT 代码 | GPL-2.0-or-later |
| [Radix UI](https://github.com/radix-ui/primitives)、[CVA](https://github.com/joe-bell/cva)、[clsx](https://github.com/lukeed/clsx)、[tailwind-merge](https://github.com/dcastil/tailwind-merge) | 继承的 UI 基础组件 | MIT |

## AI 去背景模型

- 上游：[ZhengPeng7/BiRefNet](https://github.com/ZhengPeng7/BiRefNet)，MIT。
- 浏览器导出：[CoderViking/birefnet-lite-onnx](https://huggingface.co/CoderViking/birefnet-lite-onnx)，模型卡标注 MIT，继承上游版权。
- 固定修订：`dc06453148f01ef4131f17e9b791345e32e8ee78`。
- 文件：`birefnet-lite-1024.onnx`。
- 发布者给出的 SHA-256：`50a57872cc739192446da2a934159f957c81af8b5a161dfda8e3daa51660ca67`。
- 输入为 ImageNet 归一化 RGB 1024×1024，输出 logits 经 sigmoid 生成透明度。应用自行实现 Worker 调度和画布合成。

原评估依赖 `@imgly/background-removal` 使用 AGPL-3.0，已从本项目移除；未以 MIT 名义重新分发它。

## 外部媒体引擎

[yt-dlp](https://github.com/yt-dlp/yt-dlp) 和 [FFmpeg](https://ffmpeg.org/legal.html) 是独立运行工具。yt-dlp 源码与各二进制发布物的许可可能不同；FFmpeg 许可取决于编译选项。镜像中安装的 Debian FFmpeg 保留 `/usr/share/doc` 的版权文件，相关源码可从对应 Debian 源码包获取。镜像发布前仍应检查实际包含的二进制、依赖、版权通知及源码提供义务。

## 代码与视觉来源

- [Bright Video](https://github.com/teawalklam-ux/bright-video)：本项目维护者已有的媒体采集基础代码。新项目按维护者授权使用 MIT；不改变旧项目原有许可证。
- [OmniTools](https://github.com/iib0011/omni-tools)：分类导航、浏览器本地工具架构参考；MIT。未直接复制其代码或镜像层。
- [Hallmark](https://github.com/nutlope/hallmark)：视觉层级与简洁界面参考；未复制代码或图片。
- [Microkit](https://github.com/henriquegpb/microkit)：下拉 Blur Glide、数字微调与展开页签等微交互参考，MIT。已改写成项目 CSS 与 拾光色板，未引入 Tailwind。
- [MeTube](https://github.com/alexta69/metube)、[yt-dlp-web-ui](https://github.com/marcopiovanello/yt-dlp-web-ui)：此前媒体队列交互调研；非运行依赖。
- 图像/PDF 文字水印为项目自有画布实现，参数交互参考常见本地水印工具，未引入第三方水印库。

以上来源不代表任何官方隶属、合作或背书。媒体平台、模型发布者与第三方依赖对本应用没有可用性保证。
