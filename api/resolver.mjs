import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import {
  cookieArgs,
  ffmpegArgs,
  getEngineHealth,
  getCookiePath,
  getYtDlpPath,
  platformRequestArgs,
} from "./engine.mjs";
import {
  inspectMediaUrl,
  isCreatorHomePath,
  ytDlpSourceUrl,
} from "./platforms.mjs";
import { inspectPlatformPage, publicResponse } from "./platform-state.mjs";
import {
  MediaError,
  isCancelled,
  normalizeMediaError,
  validateAccess,
  withMediaAccess,
} from "./media-access.mjs";
import { cookieRevision, mediaResolutions } from "./media-resolutions.mjs";

const execFileAsync = promisify(execFile);

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "--:--";
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return undefined;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function buildPresets(formats = [], media = {}, platformId) {
  const videoFormats = formats.filter(
    (format) => format.vcodec && format.vcodec !== "none",
  );
  const heights = [
    ...new Set(
      videoFormats.map((format) => format.height).filter(Number.isFinite),
    ),
  ].sort((a, b) => b - a);
  const approximateSize = (height) => {
    const candidate = videoFormats.find(
      (format) =>
        format.height === height && (format.filesize || format.filesize_approx),
    );
    return formatSize(candidate?.filesize || candidate?.filesize_approx);
  };
  const presets = videoFormats.length
    ? [
        {
          id: "best",
          label: heights[0] ? `最高 ${heights[0]}P` : "最佳可用",
          detail: "最佳视频 + 音频",
          ext: "mp4",
          size: approximateSize(heights[0]),
        },
      ]
    : [];
  if (heights.some((height) => height >= 1080))
    presets.push({
      id: "1080",
      label: "1080P",
      detail: "最高 1080P，自动合并音频",
      ext: "mp4",
      size: approximateSize(1080),
    });
  if (heights.some((height) => height >= 720))
    presets.push({
      id: "720",
      label: "720P",
      detail: "节省空间，自动合并音频",
      ext: "mp4",
      size: approximateSize(720),
    });
  if (formats.some((format) => format.acodec && format.acodec !== "none"))
    presets.push({
      id: "audio",
      label: "仅音频",
      detail: "转换为高质量 MP3",
      ext: "mp3",
    });
  if (media.thumbnail || media.thumbnails?.length)
    presets.push({
      id: "cover",
      label: "作品封面",
      detail: "提取可用的最高质量封面",
      ext: "jpg",
    });
  return presets;
}

function normalizeResolveError(error, platformId) {
  const raw = `${error?.stderr || ""}\n${error?.message || ""}`;
  if (
    platformId === "douyin" &&
    /fresh cookies|cookies|sign in|login/i.test(raw)
  ) {
    return new Error(
      "抖音公开视频游客解析失败。请改用分享短链，或导入该平台的 cookies.txt 后重试。",
    );
  }
  if (
    platformId === "bilibili" &&
    /cookies|sign in|login|authentication/i.test(raw)
  )
    return new Error(
      "哔哩哔哩公开稿件通常无需 Cookie。当前请求被要求登录，请检查链接是否为大会员/分P受限内容，或导入有效 Cookie 后重试。",
    );
  if (/sign in|login|cookies|not logged|authentication/i.test(raw))
    return new Error(
      "平台要求登录。请导入该平台的 cookies.txt 后重试。",
    );
  if (/403|forbidden/i.test(raw))
    return new Error(
      "平台拒绝了解析请求。公开内容可稍后重试；若仍失败再更新 Cookie。",
    );
  if (/no video formats/i.test(raw))
    return new Error(
      "没有找到可下载格式。该平台可能需要 Cookie，或解析规则需要更新。",
    );
  if (/unsupported url/i.test(raw))
    return new Error("当前下载引擎暂不支持这个作品链接。");
  if (/timed out|timeout/i.test(raw))
    return new Error("平台响应超时，请稍后重试。");
  return new Error(
    "平台解析失败，请检查作品链接或稍后重试。公开抖音视频、小红书图文和 B 站稿件会先尝试游客访问，不会绕过平台权限。",
  );
}

function galleryResult(media) {
  const assets = media.assets?.length
    ? media.assets
    : media.images.map((url) => ({ type: "image", url }));
  const imageCount = assets.filter((asset) => asset.type === "image").length;
  const videoCount = assets.filter((asset) => asset.type === "video").length;
  return {
    ...media,
    images: undefined,
    assets: undefined,
    videos: undefined,
    duration: videoCount
      ? `${imageCount} 张图片 + ${videoCount} 段动态视频`
      : `${imageCount} 张图片`,
    mode: "live",
    formats: [
      {
        id: "images",
        label: videoCount ? "完整媒体包" : "作品图片",
        detail: videoCount
          ? `保存页面实际返回的 ${imageCount} 张图片与 ${videoCount} 段视频`
          : `下载页面实际返回的 ${imageCount} 张图片，不额外加水印`,
        ext: "zip",
      },
      {
        id: "cover",
        label: "作品封面",
        detail: "保存第一张作品图片",
        ext: "image",
      },
    ],
  };
}

export function resolveFromInspectedMedia(media) {
  if (!media) return null;
  if (media.images?.length) return galleryResult(media);
  if (media.videos?.length)
    return {
      id: media.id,
      sourceUrl: media.sourceUrl,
      title: media.title || "未命名作品",
      creator: media.creator || "创作者",
      duration: "页面视频",
      thumbnail: media.thumbnail || undefined,
      platform: media.platform,
      mode: "live",
      formats: [
        {
          id: "best",
          label: "原片视频",
          detail: "保存作品页面实际返回的视频",
          ext: "mp4",
        },
        ...(media.thumbnail
          ? [
              {
                id: "cover",
                label: "作品封面",
                detail: "保存页面返回的封面图",
                ext: "jpg",
              },
            ]
          : []),
      ],
    };
  return null;
}

async function dumpYtDlp(url, platformId, { useCookies = false, signal } = {}) {
  const cookies = useCookies ? cookieArgs(platformId) : [];
  const source = ytDlpSourceUrl(url, platformId, cookies.length > 0);
  const { stdout } = await execFileAsync(
    getYtDlpPath(),
    [
      "--ignore-config",
      "--dump-single-json",
      "--no-playlist",
      "--no-warnings",
      "--skip-download",
      ...ffmpegArgs(),
      ...platformRequestArgs(platformId),
      ...cookies,
      source,
    ],
    { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 60_000, signal },
  );
  return JSON.parse(stdout);
}

function isShortShareHost(hostname, platform) {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return platform.shortHosts.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

async function canonicalizeMediaUrl(value, { useCookies = true, signal } = {}) {
  const first = inspectMediaUrl(value);
  if (!isShortShareHost(first.parsed.hostname, first.platform)) return first;
  try {
    const { url, response } = await publicResponse(first.parsed.href, {
      hosts: first.platform.hosts,
      platform: first.platform.id,
      useCookies,
      signal,
    });
    response.destroy();
    return inspectMediaUrl(url);
  } catch (error) {
    if (isCancelled(error, signal)) throw error;
    const upstream = normalizeMediaError(error);
    if (
      [
        "AUTH_REQUIRED",
        "ACCESS_DENIED",
        "RATE_LIMITED",
        "NETWORK_ERROR",
        "TIMEOUT",
      ].includes(upstream.code)
    )
      throw upstream;
    throw new MediaError(
      "INVALID_SOURCE",
      "短链接无法安全展开，请确认链接仍有效，或粘贴浏览器打开后的完整作品链接。",
    );
  }
}

export async function resolveMedia(value, { access = "auto", signal } = {}) {
  validateAccess(access);
  const initial = inspectMediaUrl(value);
  return withMediaAccess(
    async (mode) => {
      const useCookies = mode === "authenticated";
      const { parsed, platform } = await canonicalizeMediaUrl(value, {
        useCookies,
        signal,
      });
      let pageError;
      if (["douyin", "xiaohongshu", "instagram"].includes(platform.id)) {
        let media;
        try {
          media = await inspectPlatformPage(parsed.href, {
            useCookies,
            signal,
          });
        } catch (error) {
          if (isCancelled(error, signal)) throw error;
          pageError = error;
        }
        const fromPage = resolveFromInspectedMedia(media);
        if (fromPage) {
          const revision = useCookies
            ? await cookieRevision(platform.id)
            : null;
          return {
            ...fromPage,
            sourceUrl: parsed.href,
            access: mode,
            requestedAccess: access,
            ...mediaResolutions.put({
              sourceUrl: parsed.href,
              platform: platform.id,
              access: mode,
              media,
              revision,
            }),
          };
        }
      }
      const health = await getEngineHealth();
      if (!health.ytDlp.ready) {
        if (pageError) throw normalizeMediaError(pageError);
        throw new MediaError(
          "ENGINE_UNAVAILABLE",
          "yt-dlp 下载引擎尚未安装，请先运行 npm run setup:engine。",
        );
      }
      const media = await dumpYtDlp(parsed.href, platform.id, {
        useCookies,
        signal,
      });
      const formats = buildPresets(media.formats, media, platform.id);
      if (!formats.length) throw new Error("解析引擎未返回可下载格式。");
      return {
        id: String(
          media.id ||
            createHash("sha1").update(parsed.href).digest("hex").slice(0, 12),
        ),
        sourceUrl: parsed.href,
        title: media.title || "未命名作品",
        creator: media.uploader || media.channel || platform.name,
        duration: formatDuration(media.duration),
        thumbnail:
          typeof media.thumbnail === "string"
            ? media.thumbnail.replace(/^http:/, "https:")
            : undefined,
        platform: platform.id,
        mode: "live",
        formats,
        access: mode,
        requestedAccess: access,
      };
    },
    {
      access,
      hasSavedCookies: Boolean(getCookiePath(initial.platform.id)),
      signal,
    },
  );
}

function entryUrl(entry, platformId) {
  const candidate = entry.webpage_url || entry.original_url || entry.url;
  if (typeof candidate === "string" && /^https?:\/\//i.test(candidate)) {
    try {
      const inspected = inspectMediaUrl(candidate);
      if (inspected.platform.id === platformId) return inspected.parsed.href;
    } catch {}
  }
  const id = String(entry.id || "");
  if (!id) return null;
  if (platformId === "douyin") return `https://www.douyin.com/video/${id}`;
  if (platformId === "xiaohongshu")
    return `https://www.xiaohongshu.com/explore/${id}`;
  if (platformId === "instagram") return `https://www.instagram.com/p/${id}/`;
  return null;
}

export async function resolveAccount(value, { offset = 0 } = {}) {
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 980 ||
    offset % 20
  )
    throw new Error("采集位置必须是 0–980 之间的 20 的倍数。");
  const { parsed, platform } = await canonicalizeMediaUrl(value);
  if (!["douyin", "xiaohongshu", "instagram"].includes(platform.id))
    throw new Error("账号采集支持抖音、小红书和 Instagram 主页。");
  if (!isCreatorHomePath(platform.id, parsed.pathname))
    throw new Error(
      "请使用创作者主页完整链接。小红书为 /user/profile/…，抖音为 /user/…，Instagram 为 /用户名/。分享短链会尝试自动展开；失败时请在浏览器打开后复制地址栏链接。",
    );
  const profile = await inspectPlatformPage(parsed.href, {
    account: true,
    offset,
  }).catch(() => null);
  if (profile?.entries.length && platform.id !== "instagram") return profile;
  const health = await getEngineHealth();
  if (!health.ytDlp.ready) {
    if (profile?.entries.length) return profile;
    throw new Error("yt-dlp 下载引擎尚未安装。");
  }
  try {
    const { stdout } = await execFileAsync(
      getYtDlpPath(),
      [
        "--dump-single-json",
        "--flat-playlist",
        "--playlist-start",
        String(offset + 1),
        "--playlist-end",
        String(offset + 20),
        "--no-warnings",
        "--skip-download",
        ...platformRequestArgs(platform.id),
        ...cookieArgs(platform.id),
        parsed.href,
      ],
      { windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 120_000 },
    );
    const account = JSON.parse(stdout);
    const entries = (Array.isArray(account.entries) ? account.entries : [])
      .filter((entry) => entry && typeof entry === "object")
      .map((entry) => ({
        id: String(
          entry.id ||
            createHash("sha1")
              .update(JSON.stringify(entry))
              .digest("hex")
              .slice(0, 12),
        ),
        title: entry.title || entry.description || "未命名作品",
        url: entryUrl(entry, platform.id),
        thumbnail: entry.thumbnail || entry.thumbnails?.at?.(-1)?.url || null,
        creator:
          entry.uploader ||
          entry.channel ||
          account.uploader ||
          account.title ||
          platform.name,
        timestamp: Number.isFinite(entry.timestamp) ? entry.timestamp : null,
      }))
      .filter((entry) => entry.url)
      .slice(0, 20);
    if (!entries.length)
      throw new Error(
        "主页没有返回可采集的公开作品。请检查主页链接和 Cookie 是否有效。",
      );
    return {
      platform: platform.id,
      title: account.title || account.uploader || `${platform.name}账号`,
      creator:
        account.uploader || account.channel || account.title || platform.name,
      entries,
      sourceUrl: parsed.href,
      offset,
      pageSize: 20,
      hasPrevious: offset > 0,
      hasNext: entries.length === 20,
    };
  } catch (error) {
    if (profile?.entries.length) return profile;
    throw normalizeResolveError(error, platform.id);
  }
}
