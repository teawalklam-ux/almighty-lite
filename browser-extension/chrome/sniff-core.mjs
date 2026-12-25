export const MEDIA_HOSTS = [
  "douyinpic.com",
  "douyincdn.com",
  "douyinvod.com",
  "snssdk.com",
  "douyin.com",
  "iesdouyin.com",
  "byteimg.com",
  "ibytedtos.com",
  "bytecdn.cn",
  "bytevcloud.com",
  "volcvideo.com",
  "pstatp.com",
  "xhscdn.com",
  "xiaohongshu.com",
  "bilivideo.com",
  "hdslb.com",
  "cdninstagram.com",
  "fbcdn.net",
  "yximgs.com",
  "gifshow.com",
  "kuaishou.com",
  "weibocdn.com",
  "sinaimg.cn",
  "weibo.com",
];

const EXTENSIONS = {
  video: ["mp4", "mov", "webm", "m4s"],
  audio: ["m4a", "mp3", "aac"],
  image: ["jpg", "jpeg", "png", "webp", "avif"],
};

const MIME_KIND = {
  "video/mp4": "video",
  "video/webm": "video",
  "video/quicktime": "video",
  "audio/mp4": "audio",
  "audio/mpeg": "audio",
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/avif": "image",
};

const KIND_LABEL = { video: "视频", audio: "音频", image: "图片" };

function hostAllowed(hostname) {
  const host = String(hostname || "").toLowerCase();
  return MEDIA_HOSTS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

function sanitizeReferer(value) {
  const raw = String(value || "");
  if (!raw || raw.length > 2000 || /[\r\n]/.test(raw)) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password)
      return "";
    if (parsed.port && parsed.port !== "443") return "";
    parsed.hash = "";
    return parsed.href;
  } catch {
    return "";
  }
}

function visibleName(pathname, kind) {
  const segment = pathname.split("/").filter(Boolean).pop() || KIND_LABEL[kind];
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    decoded = segment;
  }
  return (
    decoded
      .split("?")[0]
      .replace(/[\r\n\t]/g, "")
      .slice(0, 48) || KIND_LABEL[kind]
  );
}

export function describeCapture(input = {}) {
  const raw = String(input?.url || "");
  if (!raw || raw.length > 4096) return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password)
    return null;
  if (parsed.port && parsed.port !== "443") return null;
  if (!hostAllowed(parsed.hostname)) return null;
  const ext =
    parsed.pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1] || "";
  const mime = String(input.contentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const kind =
    Object.entries(EXTENSIONS).find(([, list]) => list.includes(ext))?.[0] ||
    MIME_KIND[mime] ||
    "";
  if (!kind) return null;
  const size = Number(input.size) || 0;
  if (kind === "image" && size > 0 && size < 80 * 1024) return null;
  parsed.hash = "";
  return {
    url: parsed.href,
    kind,
    referer: sanitizeReferer(input.referer),
    label: `${KIND_LABEL[kind]} · ${visibleName(parsed.pathname, kind)}`,
  };
}

export function planCaptures(items) {
  if (!Array.isArray(items)) throw new Error("没有可下载的媒体地址。");
  if (items.length > 8) throw new Error("一次最多发送 8 个已嗅探的媒体。");
  const planned = [];
  const seen = new Set();
  for (const item of items) {
    const described = describeCapture(item);
    if (!described || seen.has(described.url)) continue;
    seen.add(described.url);
    planned.push(described);
  }
  if (!planned.length) throw new Error("没有可下载的媒体地址。");
  return planned;
}

export function captureUrlPatterns() {
  return MEDIA_HOSTS.map((domain) => `*://*.${domain}/*`);
}
