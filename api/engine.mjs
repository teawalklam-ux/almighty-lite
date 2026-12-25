import "dotenv/config";
import {
  access,
  chmod,
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { constants, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import ffmpegStatic from "ffmpeg-static";
import {
  cookieHostAllowed,
  extensionCookiesToNetscape,
  mergeSetCookies,
  parseNetscape,
  serializeNetscape,
  summarizeCookies,
} from "./cookie-jar.mjs";
import { PLATFORM_RULES, isPlatformId } from "./platforms.mjs";

const execFileAsync = promisify(execFile);
export const projectRoot = fileURLToPath(new URL("..", import.meta.url));
export const dataRoot = process.env.DATA_DIR || join(projectRoot, "data");
export const downloadsRoot =
  process.env.DOWNLOADS_DIR || join(dataRoot, "downloads");
export const cookiesRoot = process.env.COOKIES_DIR || join(dataRoot, "cookies");

const localYtDlp = join(
  projectRoot,
  "bin",
  process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp",
);

export function getYtDlpPath() {
  if (process.env.YT_DLP_PATH) return process.env.YT_DLP_PATH;
  if (existsSync(localYtDlp)) return localYtDlp;
  return "yt-dlp";
}

export function getFfmpegPath() {
  return (
    process.env.FFMPEG_PATH ||
    (ffmpegStatic && existsSync(ffmpegStatic) ? ffmpegStatic : "ffmpeg")
  );
}

export function getCookiePath(platformId) {
  if (!isPlatformId(platformId)) return null;
  const path = join(cookiesRoot, `${platformId}.txt`);
  return existsSync(path) ? path : null;
}

export async function ensureDataDirectories() {
  await Promise.all([
    mkdir(downloadsRoot, { recursive: true }),
    mkdir(cookiesRoot, { recursive: true }),
  ]);
}

export async function getEngineHealth() {
  const ytDlpPath = getYtDlpPath();
  const ffmpegPath = getFfmpegPath();
  const health = {
    ready: false,
    ytDlp: { ready: false, path: ytDlpPath, version: null },
    ffmpeg: { ready: false, path: ffmpegPath, version: null },
  };

  try {
    const { stdout } = await execFileAsync(ytDlpPath, ["--version"], {
      windowsHide: true,
      timeout: 8_000,
    });
    health.ytDlp.ready = true;
    health.ytDlp.version = stdout.trim().split(/\r?\n/)[0] || "unknown";
  } catch {}

  try {
    const { stdout, stderr } = await execFileAsync(ffmpegPath, ["-version"], {
      windowsHide: true,
      timeout: 8_000,
    });
    health.ffmpeg.ready = true;
    health.ffmpeg.version =
      (stdout || stderr).trim().split(/\r?\n/)[0] || "unknown";
  } catch {}

  health.ready = health.ytDlp.ready && health.ffmpeg.ready;
  return health;
}

const jarLocks = new Map();

function withJarLock(platformId, task) {
  const previous = jarLocks.get(platformId) || Promise.resolve();
  const run = previous.catch(() => {}).then(task);
  jarLocks.set(platformId, run);
  return run;
}

async function writeCookieFile(platformId, contents) {
  await ensureDataDirectories();
  const path = join(cookiesRoot, `${platformId}.txt`);
  await writeFile(path, contents, { encoding: "utf8", mode: 0o600 });
  if (process.platform !== "win32") await chmod(path, 0o600);
}

export async function saveCookieFile(platformId, contents) {
  if (!isPlatformId(platformId)) throw new Error("未知平台。");
  if (typeof contents !== "string" || !contents.trim())
    throw new Error("Cookie 文件为空。");
  if (Buffer.byteLength(contents, "utf8") > 2 * 1024 * 1024)
    throw new Error("Cookie 文件不能超过 2 MB。");
  const firstLine = contents.trimStart().split(/\r?\n/, 1)[0];
  if (!/^#(?: Netscape)? HTTP Cookie File\s*$/.test(firstLine)) {
    throw new Error("请上传 Netscape cookies.txt 文件。");
  }
  const hosts = PLATFORM_RULES.find((rule) => rule.id === platformId).hosts;
  const cookies = parseNetscape(contents).filter((cookie) =>
    cookieHostAllowed(cookie.domain, hosts),
  );
  if (!cookies.length)
    throw new Error("文件中没有该平台的有效 Cookie 记录，请检查平台与导出格式。");
  await withJarLock(platformId, () =>
    writeCookieFile(platformId, serializeNetscape(cookies)),
  );
  return { configured: true };
}

export async function saveSyncedCookies(platformId, cookies) {
  if (!isPlatformId(platformId)) throw new Error("未知平台。");
  const hosts = PLATFORM_RULES.find((rule) => rule.id === platformId).hosts;
  return saveCookieFile(platformId, extensionCookiesToNetscape(cookies, hosts));
}

export async function absorbResponseCookies(platformId, requestUrl, headers) {
  if (!isPlatformId(platformId) || !getCookiePath(platformId)) return false;
  const raw = headers?.["set-cookie"];
  if (!raw) return false;
  const list = (Array.isArray(raw) ? raw : [raw]).filter(
    (value) => typeof value === "string" && value,
  );
  if (!list.length) return false;
  try {
    return await withJarLock(platformId, async () => {
      const path = getCookiePath(platformId);
      if (!path) return false;
      const current = await readFile(path, "utf8");
      const hosts = PLATFORM_RULES.find((rule) => rule.id === platformId).hosts;
      const merged = mergeSetCookies(current, list, requestUrl, hosts);
      if (!merged.changed) return false;
      await writeCookieFile(platformId, merged.contents);
      return true;
    });
  } catch {
    return false;
  }
}

export async function getCookieStatus(platformId) {
  if (!isPlatformId(platformId)) throw new Error("未知平台。");
  const path = join(cookiesRoot, `${platformId}.txt`);
  try {
    await access(path, constants.R_OK);
    const contents = await readFile(path, "utf8");
    const info = await stat(path);
    const summary = summarizeCookies(contents, platformId);
    return {
      configured: Boolean(contents.trim()),
      updatedAt: info.mtime.toISOString(),
      count: summary.count,
      authState: summary.authState,
      authExpiresAt: summary.authExpiresAt,
    };
  } catch {
    return {
      configured: false,
      updatedAt: null,
      count: 0,
      authState: "missing",
      authExpiresAt: null,
    };
  }
}

function syncTokenPath() {
  return join(cookiesRoot, ".sync-token");
}

export async function rotateCookieSyncToken() {
  await ensureDataDirectories();
  const token = randomBytes(32).toString("hex");
  const path = syncTokenPath();
  await writeFile(path, `${token}\n`, { encoding: "utf8", mode: 0o600 });
  if (process.platform !== "win32") await chmod(path, 0o600);
  return { configured: true, token };
}

export async function getCookieSyncTokenStatus() {
  try {
    const stored = (await readFile(syncTokenPath(), "utf8")).trim();
    return { configured: /^[a-f0-9]{64}$/i.test(stored) };
  } catch {
    return { configured: false };
  }
}

export async function assertCookieSyncToken(token) {
  let stored = "";
  try {
    stored = (await readFile(syncTokenPath(), "utf8")).trim().toLowerCase();
  } catch {
    stored = "";
  }
  const given = String(token || "")
    .trim()
    .toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(stored) || !/^[a-f0-9]{64}$/.test(given))
    return false;
  return timingSafeEqual(Buffer.from(stored), Buffer.from(given));
}

export async function deleteCookieFile(platformId) {
  if (!isPlatformId(platformId)) throw new Error("未知平台。");
  await withJarLock(platformId, () =>
    rm(join(cookiesRoot, `${platformId}.txt`), { force: true }),
  );
  return { configured: false };
}

export function cookieArgs(platformId) {
  const cookiePath = getCookiePath(platformId);
  return cookiePath ? ["--cookies", cookiePath] : [];
}

export function platformRequestArgs(platformId) {
  if (platformId === "bilibili")
    return ["--referer", "https://www.bilibili.com/"];
  if (platformId === "douyin") return ["--referer", "https://www.douyin.com/"];
  if (platformId === "xiaohongshu")
    return ["--referer", "https://www.xiaohongshu.com/"];
  return [];
}

export function ffmpegArgs() {
  const path = getFfmpegPath();
  return path ? ["--ffmpeg-location", path] : [];
}
