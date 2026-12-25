import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  rm,
  stat,
  readFile,
  writeFile,
  rename,
} from "node:fs/promises";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { ZipArchive } from "archiver";
import {
  cookieArgs,
  downloadsRoot,
  ensureDataDirectories,
  ffmpegArgs,
  getYtDlpPath,
  getCookiePath,
  platformRequestArgs,
} from "./engine.mjs";
import { inspectMediaUrl, ytDlpSourceUrl } from "./platforms.mjs";
import { inspectPlatformPage, publicResponse } from "./platform-state.mjs";
import { MEDIA_HOSTS } from "../browser-extension/chrome/sniff-core.mjs";
import {
  MediaError,
  downloadWithRefresh,
  isCancelled,
  normalizeMediaError,
  validateAccess,
  withMediaAccess,
} from "./media-access.mjs";
import { cookieRevision, mediaResolutions } from "./media-resolutions.mjs";

const jobs = new Map(),
  queue = [];
const bounded = (value, fallback, min, max) =>
  Number.isFinite(Number(value))
    ? Math.max(min, Math.min(max, Number(value)))
    : fallback;
const maxConcurrent = bounded(process.env.MAX_CONCURRENT_DOWNLOADS, 2, 1, 4);
const ttlMs = bounded(process.env.FILE_TTL_MINUTES, 60, 5, 1440) * 60_000;
const MAX_JOBS = 100;
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
let activeCount = 0;
const PRESETS = {
  auto: ["-f", "bv*+ba/b", "--merge-output-format", "mp4"],
  best: ["-f", "bv*+ba/b", "--merge-output-format", "mp4"],
  1080: [
    "-f",
    "bv*[height<=1080]+ba/b[height<=1080]/b",
    "--merge-output-format",
    "mp4",
  ],
  720: [
    "-f",
    "bv*[height<=720]+ba/b[height<=720]/b",
    "--merge-output-format",
    "mp4",
  ],
  audio: ["-f", "ba/b", "-x", "--audio-format", "mp3", "--audio-quality", "0"],
  cover: [
    "--skip-download",
    "--write-thumbnail",
    "--convert-thumbnails",
    "jpg",
  ],
  images: [],
};

function jobDirectory(id) {
  if (!UUID.test(id)) throw new Error("任务编号无效。");
  return join(downloadsRoot, id);
}
function publicJob(job) {
  const {
    id,
    state,
    platform,
    preset,
    progress,
    downloadedBytes,
    totalBytes,
    speed,
    eta,
    filename,
    error,
    createdAt,
    startedAt,
    completedAt,
    expiresAt,
    title,
    creator,
    access,
  } = job;
  return {
    id,
    state,
    platform,
    preset,
    progress,
    downloadedBytes,
    totalBytes,
    speed,
    eta,
    filename,
    error,
    createdAt,
    startedAt,
    completedAt,
    expiresAt,
    title,
    creator,
    access,
    downloadUrl:
      state === "completed" && job.filePath ? `/api/jobs/${id}/file` : null,
  };
}
async function persist(job) {
  const directory = jobDirectory(job.id);
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "job.json.tmp"),
    JSON.stringify({ ...publicJob(job), url: job.url }),
    { mode: 0o600 },
  );
  await rename(join(directory, "job.json.tmp"), join(directory, "job.json"));
}
function scheduleCleanup(job) {
  clearTimeout(job.cleanupTimer);
  job.cleanupTimer = setTimeout(
    () => cleanupJob(job.id).catch(() => {}),
    Math.max(1, new Date(job.expiresAt).getTime() - Date.now()),
  );
  job.cleanupTimer.unref?.();
}
async function finish(job, state, error = null) {
  job.state = state;
  job.error = error;
  job.completedAt = new Date().toISOString();
  job.expiresAt = new Date(Date.now() + ttlMs).toISOString();
  if (state === "completed") job.progress = 100;
  await persist(job);
  scheduleCleanup(job);
}
function newJob(values) {
  return {
    id: randomUUID(),
    state: "queued",
    progress: 0,
    downloadedBytes: null,
    totalBytes: null,
    speed: null,
    eta: null,
    filename: null,
    filePath: null,
    error: null,
    child: null,
    controller: null,
    pins: 0,
    cleanupTimer: null,
    createdAt: new Date().toISOString(),
    startedAt: null,
    completedAt: null,
    expiresAt: null,
    ...values,
  };
}
function mediaExtension(type, url, fallback) {
  const mapped = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/avif": "avif",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/webm": "webm",
    "audio/mp4": "m4a",
    "audio/mpeg": "mp3",
    "audio/webm": "webm",
  }[type];
  if (mapped) return mapped;
  if (type && type !== "application/octet-stream") return null;
  const fromUrl = String(url).match(
    /\.(mp4|mov|webm|m4a|jpg|jpeg|png|webp)(?:$|[?#])/i,
  );
  if (fromUrl) {
    const ext = fromUrl[1].toLowerCase();
    return ext === "jpeg" ? "jpg" : ext;
  }
  if (!type || type === "application/octet-stream") return fallback;
  return null;
}

export function sanitizeExportName(name, fallback = "item") {
  const cleaned = String(name ?? "")
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 80);
  if (!cleaned || cleaned === "." || cleaned === "..") return fallback;
  return cleaned;
}

function zipPromise(outputPath, populate) {
  return new Promise((resolveArchive, rejectArchive) => {
    const output = createWriteStream(outputPath);
    const archive = new ZipArchive({ zlib: { level: 1 } });
    const fail = (error) => {
      archive.abort();
      output.destroy();
      rejectArchive(error);
    };
    output.once("close", resolveArchive);
    output.once("error", fail);
    archive.once("error", fail);
    archive.once("warning", fail);
    archive.pipe(output);
    populate(archive);
    archive.finalize().catch(fail);
  });
}

export async function zipFiles(outputPath, files, manifest = null) {
  await zipPromise(outputPath, (archive) => {
    files.forEach((file, index) =>
      archive.file(file.path, {
        name: `${String(index + 1).padStart(2, "0")}-${basename(file.path)}`,
      }),
    );
    if (manifest)
      archive.append(`${JSON.stringify(manifest, null, 2)}\n`, {
        name: "manifest.json",
      });
  });
}

export async function zipDirectory(outputPath, directory) {
  await zipPromise(outputPath, (archive) => {
    archive.directory(directory, false);
  });
}

async function copyGalleryMedia(source, destDir, prefix) {
  const folder = `${prefix}-${sanitizeExportName(source.title, "images")}`;
  const folderPath = join(destDir, folder);
  await mkdir(folderPath, { recursive: true });
  const sourceDir = dirname(source.filePath);
  const mediaFiles = (await readdir(sourceDir, { withFileTypes: true }))
    .filter(
      (entry) =>
        entry.isFile() &&
        /^(?:image|video)-\d+\.(?:jpe?g|png|webp|avif|mp4|mov|webm)$/i.test(
          entry.name,
        ),
    )
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 50);
  if (!mediaFiles.length) throw new Error("媒体包缺少可导出的原始文件。");
  for (const media of mediaFiles) {
    await copyFile(join(sourceDir, media.name), join(folderPath, media.name));
  }
  return folder;
}

export async function materializeBatch(sources, destDir) {
  await mkdir(destDir, { recursive: true });
  const entries = [];
  for (const [index, source] of sources.entries()) {
    const prefix = String(index + 1).padStart(2, "0");
    let archivePath;
    if (
      ["images", "auto"].includes(source.preset) &&
      /\.zip$/i.test(source.filename || "")
    )
      archivePath = await copyGalleryMedia(source, destDir, prefix);
    else {
      archivePath = `${prefix}-${sanitizeExportName(basename(source.filePath), "file")}`;
      await copyFile(source.filePath, join(destDir, archivePath));
    }
    entries.push({
      id: source.id,
      sourceUrl: source.url,
      platform: source.platform,
      preset: source.preset,
      file: archivePath,
    });
  }
  const manifest = { createdAt: new Date().toISOString(), entries };
  await writeFile(
    join(destDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return manifest;
}

export function getCompletedMediaJobs(jobIds) {
  if (
    !Array.isArray(jobIds) ||
    !jobIds.length ||
    jobIds.length > 20 ||
    new Set(jobIds).size !== jobIds.length
  )
    throw new Error("归档需要 1–20 个不重复任务。");
  const sources = jobIds.map((id) => jobs.get(id));
  if (
    sources.some(
      (job) =>
        !job ||
        job.preset === "archive" ||
        job.preset === "nas-export" ||
        job.state !== "completed" ||
        !job.filePath ||
        !existsSync(job.filePath),
    )
  )
    throw new Error("只能归档已完成且未过期的媒体任务。");
  return sources;
}

async function downloadDirectAsset(
  job,
  directory,
  asset,
  index,
  total,
  maxBytes,
  hosts,
) {
  const options = {
    signal: job.controller.signal,
    referer: job.url,
    hosts,
    platform: job.platform,
    useCookies: false,
  };
  let response;
  try {
    ({ response } = await publicResponse(asset.url, options));
  } catch (error) {
    if (isCancelled(error, job.controller.signal)) throw error;
    if (
      job.access !== "authenticated" ||
      ![401, 403].includes(error?.statusCode)
    )
      throw error;
    ({ response } = await publicResponse(asset.url, {
      ...options,
      useCookies: true,
    }));
  }
  const type = String(response.headers["content-type"] || "").split(";")[0];
  const ext = mediaExtension(
    type,
    asset.url,
    asset.type === "video" ? "mp4" : asset.type === "audio" ? "m4a" : "jpg",
  );
  if (!ext) {
    response.destroy();
    throw new Error("媒体地址没有返回受支持的图片或视频文件。");
  }
  let size = 0;
  const limiter = new Transform({
    transform(chunk, encoding, callback) {
      size += chunk.length;
      callback(
        size > maxBytes
          ? new Error(
              asset.type === "video"
                ? "单个视频超过大小上限。"
                : asset.type === "audio"
                  ? "单个音频超过大小上限。"
                  : "单张图片超过 50 MB。",
            )
          : null,
        chunk,
      );
    },
  });
  const filePath = join(
    directory,
    `${asset.type === "video" ? "video" : "image"}-${String(index + 1).padStart(3, "0")}.${ext}`,
  );
  await pipeline(response, limiter, createWriteStream(filePath), {
    signal: job.controller.signal,
  });
  job.progress = Math.round(((index + 1) / total) * 90);
  return filePath;
}

async function downloadGallery(job, directory, coverOnly = false, media) {
  const coverUrl = media?.images?.[0] || (coverOnly ? media?.thumbnail : null);
  if (coverOnly) {
    if (!coverUrl) return null;
    job.title = media.title;
    job.creator = media.creator;
    return downloadDirectAsset(
      job,
      directory,
      { type: "image", url: coverUrl },
      0,
      1,
      50 * 1024 * 1024,
    );
  }
  if (!media?.images?.length) {
    throw new MediaError(
      "NO_MEDIA",
      "该作品未返回发布图片。请检查作品类型；需要登录的内容请导入有效 Cookie 后重新解析。",
    );
  }
  job.title = media.title;
  job.creator = media.creator;
  const assets = media.assets?.length
    ? media.assets
    : media.images.map((url) => ({ type: "image", url }));
  const files = [];
  for (const [index, asset] of assets.entries()) {
    const path = await downloadDirectAsset(
      job,
      directory,
      asset,
      index,
      assets.length,
      (asset.type === "video" ? 500 : 50) * 1024 * 1024,
    );
    files.push({ path });
  }
  const path = join(directory, "images.zip");
  await zipFiles(path, files, {
    title: media.title,
    creator: media.creator,
    count: files.length,
    imageCount: assets.filter((asset) => asset.type === "image").length,
    videoCount: assets.filter((asset) => asset.type === "video").length,
    source: job.url,
  });
  return path;
}

async function downloadPageVideo(job, directory, media) {
  const url = media.videos?.[0];
  if (!url) throw new Error("作品页面没有返回可下载视频。");
  job.title = media.title;
  job.creator = media.creator;
  const filePath = await downloadDirectAsset(
    job,
    directory,
    { type: "video", url },
    0,
    1,
    2 * 1024 * 1024 * 1024,
  );
  const ext = extname(filePath);
  const named = join(
    directory,
    `${sanitizeExportName(media.title, "video")}${ext}`,
  );
  if (named !== filePath) await rename(filePath, named);
  return named;
}

async function runEngine(job, directory) {
  const cookies =
    job.access === "authenticated" ? cookieArgs(job.platform) : [];
  const args = [
    "--ignore-config",
    "--no-playlist",
    "--newline",
    "--progress",
    "--progress-delta",
    "0.5",
    "--no-warnings",
    "--socket-timeout",
    "30",
    "--retries",
    "2",
    "--fragment-retries",
    "2",
    "--concurrent-fragments",
    "2",
    "--max-filesize",
    process.env.MAX_FILE_SIZE || "2G",
    "--progress-template",
    "download:__ALLMIGHTY__%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes_estimate)s",
    ...ffmpegArgs(),
    ...platformRequestArgs(job.platform),
    ...cookies,
    ...PRESETS[job.preset],
    "-o",
    join(directory, "%(title).100B [%(id)s].%(ext)s"),
    "--",
    ytDlpSourceUrl(job.url, job.platform, cookies.length > 0),
  ];
  const child = spawn(getYtDlpPath(), args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    signal: job.controller.signal,
  });
  job.child = child;
  let stderr = "",
    buffer = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-6000);
  });
  child.stdout.on("data", (chunk) => {
    const lines = (buffer + chunk).split(/\r?\n/);
    buffer = (lines.pop() || "").slice(-4000);
    for (const line of lines)
      if (line.startsWith("__ALLMIGHTY__")) {
        const [percent, downloaded, total] = line
          .slice("__ALLMIGHTY__".length)
          .split("|");
        job.progress = Math.min(99, Number.parseFloat(percent) || 0);
        job.downloadedBytes = Number(downloaded) || null;
        job.totalBytes = Number(total) || null;
      }
  });
  let engineError;
  const code = await new Promise((resolveExit) => {
    child.once("error", (error) => {
      engineError = error;
      resolveExit(-1);
    });
    child.once("close", resolveExit);
  });
  job.child = null;
  if (job.controller.signal.aborted) throw new Error("任务已取消。");
  if (code !== 0) {
    if (engineError?.code === "ENOENT")
      throw new MediaError(
        "ENGINE_UNAVAILABLE",
        "下载引擎尚未安装，请先配置 yt-dlp。",
      );
    if (engineError) throw normalizeMediaError(engineError);
    if (/ENOSPC/i.test(stderr))
      throw new MediaError("STORAGE_FULL", "NAS 空间不足，请释放空间后重试。");
    throw normalizeMediaError({ message: stderr });
  }
  const candidates = [];
  for (const name of await readdir(directory)) {
    const image = /\.(jpg|jpeg|png|webp|avif)$/i.test(name);
    if (
      job.preset === "cover"
        ? !image
        : !/\.(mp4|mkv|webm|mp3|m4a|opus|ogg|flac|mov)$/i.test(name)
    )
      continue;
    const path = join(directory, name),
      info = await stat(path);
    if (info.isFile() && info.size) candidates.push({ path, size: info.size });
  }
  candidates.sort((a, b) => b.size - a.size);
  if (!candidates.length)
    throw new Error("引擎未生成可交付文件，文件可能超出大小限制。");
  return candidates[0].path;
}

async function downloadPlatform(job, directory, cached) {
  const signal = job.controller.signal;
  const loadMedia = () =>
    inspectPlatformPage(job.url, {
      signal,
      useCookies: job.access === "authenticated",
    });
  let media = cached?.access === job.access ? cached.media : null;
  if (!media && ["douyin", "xiaohongshu", "instagram"].includes(job.platform)) {
    try {
      media = await loadMedia();
    } catch (error) {
      if (isCancelled(error, signal)) throw error;
    }
  }
  const download = async (pageMedia) => {
    if (job.preset === "auto" && pageMedia?.images?.length)
      return downloadGallery(job, directory, false, pageMedia);
    if (
      ["auto", "best"].includes(job.preset) &&
      pageMedia?.videos?.length &&
      !pageMedia.images?.length
    )
      return downloadPageVideo(job, directory, pageMedia);
    if (job.preset === "images" || (job.preset === "cover" && pageMedia))
      return downloadGallery(job, directory, job.preset === "cover", pageMedia);
    return null;
  };
  let filePath = null;
  if (media || job.preset === "images") {
    filePath = await downloadWithRefresh({
      initialMedia: media,
      loadMedia,
      download,
      signal,
      beforeRefresh: async () => {
        job.progress = 0;
        // Only remove this task's generated partial assets before a fresh gallery.
        for (const name of await readdir(directory))
          if (/^(?:image|video)-\d+\.[a-z0-9]+$/i.test(name))
            await rm(join(directory, name), { force: true });
      },
    });
  }
  return filePath || runEngine(job, directory);
}

async function runJob(job) {
  job.controller = new AbortController();
  const timeout = setTimeout(() => {
    job.timedOut = true;
    job.controller.abort();
  }, 30 * 60_000);
  timeout.unref();
  try {
    job.state = "running";
    job.startedAt = new Date().toISOString();
    await persist(job);
    const directory = jobDirectory(job.id);
    let filePath = null;
    if (job.preset === "capture")
      filePath = await downloadCaptured(job, directory);
    if (!filePath) {
      const cached = mediaResolutions.get(
        job.resolutionId,
        job.url,
        await cookieRevision(job.platform),
      );
      let previousAccess;
      filePath = await withMediaAccess(
        async (access) => {
          if (previousAccess && previousAccess !== access) {
            job.controller.signal.throwIfAborted();
            // A failed anonymous attempt must not leave fragments eligible for
            // delivery after an authenticated retry succeeds.
            for (const entry of await readdir(directory, {
              withFileTypes: true,
            }))
              if (
                entry.isFile() &&
                !["job.json", "job.json.tmp"].includes(entry.name)
              )
                await rm(join(directory, entry.name), { force: true });
            job.progress = 0;
            job.downloadedBytes = null;
            job.totalBytes = null;
          }
          previousAccess = access;
          job.access = access;
          return downloadPlatform(job, directory, cached);
        },
        {
          access: job.requestedAccess,
          hasSavedCookies: Boolean(getCookiePath(job.platform)),
          signal: job.controller.signal,
          preferAuthenticated: cached?.access === "authenticated",
        },
      );
    }
    if (job.controller.signal.aborted) throw new Error("任务已取消。");
    job.filePath = filePath;
    job.filename = basename(filePath);
    await finish(job, "completed");
  } catch (error) {
    await finish(
      job,
      job.state === "cancelled" ? "cancelled" : "failed",
      job.timedOut
        ? "任务超过 30 分钟，已自动停止。"
        : job.state === "cancelled"
          ? "任务已取消。"
          : error instanceof Error &&
              !/ENOENT|EACCES|spawn|[A-Z]:\\/i.test(error.message)
            ? error.message
            : "任务执行失败，请检查引擎与存储空间。",
    ).catch(() => {
      job.state = "failed";
      job.error = "无法保存任务，请检查磁盘空间。";
    });
  } finally {
    clearTimeout(timeout);
    job.child = null;
    job.controller = null;
  }
}
function enqueueNext() {
  while (activeCount < maxConcurrent && queue.length) {
    const job = queue.shift();
    if (job.state !== "queued") continue;
    activeCount++;
    runJob(job).finally(() => {
      activeCount--;
      enqueueNext();
    });
  }
}

export async function createDownloadJob({
  url,
  preset = "best",
  access = "auto",
  resolutionId,
}) {
  validateAccess(access);
  const { parsed, platform } = inspectMediaUrl(url);
  if (!Object.hasOwn(PRESETS, preset)) throw new Error("未知下载格式。");
  if (jobs.size >= MAX_JOBS)
    throw new Error("临时任务已达 100 个，请等待过期清理后重试。");
  if (
    preset === "images" &&
    !["douyin", "xiaohongshu", "instagram"].includes(platform.id)
  )
    throw new Error("媒体包采集当前支持抖音、小红书与 Instagram。");
  const job = newJob({
    url: parsed.href,
    platform: platform.id,
    preset,
    requestedAccess: access,
    resolutionId:
      typeof resolutionId === "string" && UUID.test(resolutionId)
        ? resolutionId
        : undefined,
  });
  jobs.set(job.id, job);
  try {
    await persist(job);
  } catch (cause) {
    jobs.delete(job.id);
    throw new Error("无法创建任务目录，请检查数据卷权限。", { cause });
  }
  queue.push(job);
  enqueueNext();
  return publicJob(job);
}

export async function createCaptureJob(item) {
  if (!item?.url || !["video", "audio", "image"].includes(item.kind))
    throw new Error("没有可下载的媒体地址。");
  if (jobs.size >= MAX_JOBS)
    throw new Error("临时任务已达 100 个，请等待过期清理后重试。");
  const job = newJob({
    url: item.referer || "",
    platform: "capture",
    preset: "capture",
    title: item.label || "嗅探媒体",
    assetUrl: item.url,
    captureKind: item.kind,
  });
  jobs.set(job.id, job);
  try {
    await persist(job);
  } catch {
    jobs.delete(job.id);
    throw new Error("无法创建任务目录，请检查数据卷权限。");
  }
  queue.push(job);
  enqueueNext();
  return publicJob(job);
}

async function downloadCaptured(job, directory) {
  if (!job.assetUrl) throw new Error("嗅探地址已失效，请在浏览器里重新发送。");
  const type =
    job.captureKind === "image"
      ? "image"
      : job.captureKind === "audio"
        ? "audio"
        : "video";
  const maxBytes =
    type === "image"
      ? 50 * 1024 * 1024
      : type === "audio"
        ? 200 * 1024 * 1024
        : 2 * 1024 * 1024 * 1024;
  const filePath = await downloadDirectAsset(
    job,
    directory,
    { type, url: job.assetUrl },
    0,
    1,
    maxBytes,
    MEDIA_HOSTS,
  );
  const ext = extname(filePath);
  const named = join(
    directory,
    `${sanitizeExportName(job.title, "capture")}${ext}`,
  );
  if (named !== filePath) await rename(filePath, named);
  return named;
}

export async function createBatchArchive({ jobIds }) {
  const sources = getCompletedMediaJobs(jobIds);
  if (jobs.size >= MAX_JOBS) throw new Error("临时任务已达上限，请稍后重试。");
  const job = newJob({
    platform: "batch",
    preset: "archive",
    state: "running",
    startedAt: new Date().toISOString(),
  });
  jobs.set(job.id, job);
  sources.forEach((source) => source.pins++);
  try {
    await persist(job);
    const bundleDir = join(jobDirectory(job.id), "bundle");
    // Manifest comes from server-owned jobs, not arbitrary client-supplied data.
    await materializeBatch(sources, bundleDir);
    job.filePath = join(jobDirectory(job.id), "account-archive.zip");
    job.filename = "account-archive.zip";
    await zipDirectory(job.filePath, bundleDir);
    await finish(job, "completed");
    return publicJob(job);
  } catch {
    await finish(job, "failed", "归档失败，请检查可用磁盘空间后重试。");
    throw new Error(job.error);
  } finally {
    sources.forEach((source) => source.pins--);
  }
}

export async function beginBundleExport(jobIds, preset = "nas-export") {
  const sources = getCompletedMediaJobs(jobIds);
  if (jobs.size >= MAX_JOBS) throw new Error("临时任务已达上限，请稍后重试。");
  const job = newJob({
    platform: "batch",
    preset,
    state: "running",
    startedAt: new Date().toISOString(),
  });
  jobs.set(job.id, job);
  sources.forEach((source) => source.pins++);
  try {
    await persist(job);
    const bundleDir = join(jobDirectory(job.id), "bundle");
    await materializeBatch(sources, bundleDir);
    return { job, sources, bundleDir };
  } catch (error) {
    sources.forEach((source) => source.pins--);
    await finish(job, "failed", "导出失败，请检查可用磁盘空间后重试。").catch(
      () => {},
    );
    throw error;
  }
}

export async function completeBundleExport(job, sources) {
  sources.forEach((source) => source.pins--);
  await finish(job, "completed");
}

export async function failBundleExport(job, sources, message) {
  sources.forEach((source) => source.pins--);
  await finish(job, "failed", message);
}
export function getDownloadJob(id) {
  const job = jobs.get(id);
  return job ? publicJob(job) : null;
}
export function getDownloadFile(id) {
  const job = jobs.get(id);
  if (
    !job ||
    job.state !== "completed" ||
    !job.filePath ||
    !existsSync(job.filePath)
  )
    return null;
  return { path: job.filePath, filename: job.filename, job };
}
export async function cancelDownloadJob(id) {
  const job = jobs.get(id);
  if (!job) return null;
  if (
    !["queued", "running"].includes(job.state) ||
    job.preset === "archive" ||
    job.preset === "nas-export"
  )
    return publicJob(job);
  const wasQueued = job.state === "queued";
  job.state = "cancelled";
  job.error = "任务已取消。";
  job.controller?.abort();
  if (wasQueued) await finish(job, "cancelled", "任务已取消。");
  return publicJob(job);
}
export async function cleanupJob(id) {
  const job = jobs.get(id);
  if (!job) return;
  if (job.pins || ["running", "queued"].includes(job.state)) {
    clearTimeout(job.cleanupTimer);
    job.cleanupTimer = setTimeout(() => cleanupJob(id).catch(() => {}), 60_000);
    job.cleanupTimer.unref();
    return;
  }
  clearTimeout(job.cleanupTimer);
  jobs.delete(id);
  await rm(jobDirectory(id), { recursive: true, force: true });
}

export function parseRange(range, size) {
  if (!range) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2]) || size <= 0) return false;
  let start, end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  return Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start <= end &&
    start < size
    ? { start, end }
    : false;
}
export async function streamDownloadFile(req, res, file) {
  const path = resolve(file.path);
  if (!path.startsWith(`${resolve(downloadsRoot)}${sep}`))
    throw new Error("文件路径无效。");
  const info = await stat(path),
    range = parseRange(req.headers.range, info.size);
  if (range === false) {
    res.writeHead(416, { "Content-Range": `bytes */${info.size}` });
    res.end();
    return;
  }
  const encoded = encodeURIComponent(file.filename).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const types = {
    ".mp3": "audio/mpeg",
    ".mp4": "video/mp4",
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".zip": "application/zip",
  };
  const headers = {
    "Content-Type": types[extname(file.filename)] || "application/octet-stream",
    "Content-Disposition": `attachment; filename*=UTF-8''${encoded}`,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Content-Length": range ? range.end - range.start + 1 : info.size,
  };
  if (range)
    headers["Content-Range"] = `bytes ${range.start}-${range.end}/${info.size}`;
  res.writeHead(range ? 206 : 200, headers);
  if (file.job) file.job.pins++;
  try {
    await pipeline(createReadStream(path, range || {}), res);
  } catch {
    res.destroy();
  } finally {
    if (file.job) file.job.pins--;
  }
}

await ensureDataDirectories();
// Recover metadata after restart; only UUID directories in our downloads volume.
for (const entry of await readdir(downloadsRoot, { withFileTypes: true })) {
  if (!entry.isDirectory() || !UUID.test(entry.name)) continue;
  try {
    const stored = JSON.parse(
      await readFile(join(jobDirectory(entry.name), "job.json"), "utf8"),
    );
    if (stored.id !== entry.name) continue;
    const job = newJob({
      ...stored,
      child: null,
      controller: null,
      pins: 0,
      cleanupTimer: null,
    });
    job.filePath =
      job.filename && basename(job.filename) === job.filename
        ? join(jobDirectory(job.id), job.filename)
        : null;
    jobs.set(job.id, job);
    if (["queued", "running"].includes(job.state))
      await finish(job, "failed", "NAS 已重启，未完成的任务需要手动重试。");
    else if (!job.expiresAt || new Date(job.expiresAt).getTime() <= Date.now())
      await cleanupJob(job.id);
    else scheduleCleanup(job);
  } catch {
    const info = await stat(jobDirectory(entry.name));
    if (Date.now() - info.mtimeMs > ttlMs)
      await rm(jobDirectory(entry.name), { recursive: true, force: true });
  }
}
