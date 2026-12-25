export type ToolCategoryId = "image" | "pdf" | "text" | "video";

export type ToolDefinition = {
  id: string;
  slug: string;
  category: ToolCategoryId;
  title: string;
  description: string;
  local: boolean;
  accent: string;
};

export const categories: Record<
  ToolCategoryId,
  { title: string; description: string; accent: string }
> = {
  image: {
    title: "图像",
    description: "转换、优化与本地智能处理",
    accent: "#ff7657",
  },
  pdf: { title: "PDF", description: "整理、转换与压缩文档", accent: "#7f8cff" },
  text: {
    title: "文本",
    description: "编码、清理与二维码生成",
    accent: "#f1c85b",
  },
  video: {
    title: "视频",
    description: "采集公开作品与媒体资源",
    accent: "#c9ff3d",
  },
};

export const tools: ToolDefinition[] = [
  {
    id: "media-collector",
    slug: "media",
    category: "video",
    title: "作品媒体采集",
    description: "粘贴链接下载；公开 B站/抖音/小红书图文可先不导入 Cookie",
    local: false,
    accent: "#c9ff3d",
  },
  {
    id: "account-collector",
    slug: "account",
    category: "video",
    title: "账号批量采集",
    description: "分页解析抖音、小红书或 Instagram 账号作品",
    local: false,
    accent: "#c9ff3d",
  },
  {
    id: "video-transcode",
    slug: "transcode",
    category: "video",
    title: "保留画质转码",
    description: "在浏览器内把视频转为 MP4，不缩小分辨率",
    local: true,
    accent: "#c9ff3d",
  },
  {
    id: "video-h264",
    slug: "h264",
    category: "video",
    title: "H.264 转码",
    description: "转为兼容的 H.264 MP4，可选画质，并可限制到 1080p 或 720p",
    local: true,
    accent: "#c9ff3d",
  },
  {
    id: "image-compress",
    slug: "compress",
    category: "image",
    title: "图像压缩",
    description: "降低文件体积并控制输出质量",
    local: true,
    accent: "#ff7657",
  },
  {
    id: "image-resize",
    slug: "resize",
    category: "image",
    title: "调整尺寸",
    description: "按宽高或比例缩放图片",
    local: true,
    accent: "#ff7657",
  },
  {
    id: "image-crop-rotate",
    slug: "crop-rotate",
    category: "image",
    title: "裁剪与旋转",
    description: "裁切画面并校正方向",
    local: true,
    accent: "#ff7657",
  },
  {
    id: "image-convert",
    slug: "convert",
    category: "image",
    title: "格式转换",
    description: "转换 PNG、JPEG 与 WebP",
    local: true,
    accent: "#ff7657",
  },
  {
    id: "image-ocr",
    slug: "ocr",
    category: "image",
    title: "图片文字识别",
    description: "本地识别简体中文与英文",
    local: true,
    accent: "#ff7657",
  },
  {
    id: "image-remove-background",
    slug: "remove-background",
    category: "image",
    title: "AI 去背景",
    description: "本地生成透明背景 PNG",
    local: true,
    accent: "#ff7657",
  },
  {
    id: "image-watermark",
    slug: "watermark",
    category: "image",
    title: "图像水印",
    description: "为图片叠加可重复的文字水印",
    local: true,
    accent: "#ff7657",
  },
  {
    id: "image-collage",
    slug: "collage",
    category: "image",
    title: "发票拼版",
    description: "将发票图片或 PDF 排成两联或九宫格 A4 页",
    local: true,
    accent: "#ff7657",
  },
  {
    id: "pdf-merge",
    slug: "merge",
    category: "pdf",
    title: "合并 PDF",
    description: "将多个文档依次合并",
    local: true,
    accent: "#7f8cff",
  },
  {
    id: "pdf-split",
    slug: "split",
    category: "pdf",
    title: "拆分 PDF",
    description: "逐页或按页码范围导出独立文档",
    local: true,
    accent: "#7f8cff",
  },
  {
    id: "pdf-organize",
    slug: "organize",
    category: "pdf",
    title: "页面整理",
    description: "重新排序、删除或旋转页面",
    local: true,
    accent: "#7f8cff",
  },
  {
    id: "pdf-compress",
    slug: "compress",
    category: "pdf",
    title: "压缩 PDF",
    description: "栅格化压缩扫描型文档",
    local: true,
    accent: "#7f8cff",
  },
  {
    id: "pdf-to-images",
    slug: "to-images",
    category: "pdf",
    title: "PDF 转图片",
    description: "将页面批量导出为 PNG",
    local: true,
    accent: "#7f8cff",
  },
  {
    id: "images-to-pdf",
    slug: "from-images",
    category: "pdf",
    title: "图片转 PDF",
    description: "将多张图片合成为文档",
    local: true,
    accent: "#7f8cff",
  },
  {
    id: "pdf-watermark",
    slug: "watermark",
    category: "pdf",
    title: "PDF 水印",
    description: "为文档页面叠加文字水印",
    local: true,
    accent: "#7f8cff",
  },
  {
    id: "pdf-invoice",
    slug: "invoice",
    category: "pdf",
    title: "发票报销表",
    description: "读取发票金额与事由，导出 CSV 或 Excel",
    local: true,
    accent: "#7f8cff",
  },
  {
    id: "qr-code",
    slug: "qr",
    category: "text",
    title: "二维码生成",
    description: "将文本、链接或编码生成二维码",
    local: true,
    accent: "#f1c85b",
  },
  {
    id: "base64",
    slug: "base64",
    category: "text",
    title: "Base64 编解码",
    description: "在文本与 Base64 之间转换",
    local: true,
    accent: "#f1c85b",
  },
  {
    id: "url-codec",
    slug: "url",
    category: "text",
    title: "URL 编解码",
    description: "编码或还原网址参数",
    local: true,
    accent: "#f1c85b",
  },
  {
    id: "text-clean",
    slug: "clean",
    category: "text",
    title: "文本清理",
    description: "去重、去空行与整理空白",
    local: true,
    accent: "#f1c85b",
  },
  {
    id: "text-stats",
    slug: "stats",
    category: "text",
    title: "字数统计",
    description: "统计汉字、字符、行数与字节",
    local: true,
    accent: "#f1c85b",
  },
  {
    id: "url-untrack",
    slug: "untrack",
    category: "text",
    title: "链接去跟踪",
    description: "去掉分享链接中的跟踪参数",
    local: true,
    accent: "#f1c85b",
  },
  {
    id: "file-hash",
    slug: "hash",
    category: "text",
    title: "文件哈希",
    description: "计算文件的 SHA-256 与 MD5",
    local: true,
    accent: "#f1c85b",
  },
];

export function toolPath(tool: ToolDefinition) {
  return `/tools/${tool.category}/${tool.slug}`;
}

export function findToolByPath(pathname: string) {
  return tools.find((tool) => toolPath(tool) === pathname);
}

export function toolsForCategory(category: ToolCategoryId) {
  return tools.filter((tool) => tool.category === category);
}
