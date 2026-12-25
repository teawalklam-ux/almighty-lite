import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  beginBundleExport,
  completeBundleExport,
  failBundleExport,
  sanitizeExportName,
} from "./jobs.mjs";

export const AUTH_ERROR = "用户名或密码不正确，或没有个人文件夹权限。";
const WRITE_ERROR = "无法写入个人文件夹，请检查网络或磁盘空间。";
const RATE_ERROR = "尝试次数过多，请稍后再试。";
const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;
const failures = new Map();

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatStamp(date) {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}-${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}`;
}

function quoteSmb(value) {
  return `"${String(value).replaceAll('"', "")}"`;
}

export function resetExportRateLimitForTests() {
  failures.clear();
}

export function sanitizeNasUsername(username) {
  const value = String(username ?? "").trim();
  if (
    !value ||
    value.length > 64 ||
    value === "." ||
    value === ".." ||
    /[/\\:%\u0000-\u001f]/.test(value)
  )
    throw new Error("请填写有效的 NAS 用户名。");
  return value;
}

export function buildRemoteFolder(label, now = new Date()) {
  return `拾光导出/${sanitizeExportName(label, "batch")}-${formatStamp(now)}`;
}

export function getSmbConfig() {
  const host = String(process.env.NAS_SMB_HOST || "").trim();
  const share = String(process.env.NAS_SMB_SHARE || "personal_folder").trim();
  if (!/^[A-Za-z0-9._-]+$/.test(host) || !/^[A-Za-z0-9_]+$/.test(share))
    throw new Error("未配置 NAS 个人文件夹导出。");
  return { host, share };
}

export function assertExportAllowed(ip) {
  const key = ip || "unknown";
  const entry = failures.get(key);
  if (!entry) return;
  if (entry.resetAt <= Date.now()) {
    failures.delete(key);
    return;
  }
  if (entry.count >= MAX_FAILURES) throw new Error(RATE_ERROR);
}

export function recordAuthFailure(ip) {
  const key = ip || "unknown";
  const now = Date.now();
  const entry = failures.get(key);
  if (!entry || entry.resetAt <= now)
    failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  else entry.count += 1;
}

function isAuthFailure(stderr) {
  return /logon|access.?denied|NT_STATUS_(?:LOGON|ACCESS|PASSWORD|ACCOUNT)/i.test(
    stderr,
  );
}

function runSmb(username, password, commands, spawnFn) {
  const { host, share } = getSmbConfig();
  const args = [
    `//${host}/${share}`,
    "-m",
    "SMB3",
    "-U",
    username,
    "-c",
    commands,
  ];
  const child = spawnFn(process.env.SMBCLIENT_PATH || "smbclient", args, {
    windowsHide: true,
    stdio: ["pipe", "ignore", "pipe"],
    env: { ...process.env, PASSWD_FD: "0" },
  });
  let stderr = "";
  child.stderr?.on("data", (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-4000);
  });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    child.kill?.();
  }, 120_000);
  timeout.unref?.();
  const finished = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error(WRITE_ERROR)));
    child.once("close", (code) => {
      if (timedOut) reject(new Error(WRITE_ERROR));
      else if (code === 0) resolve();
      else if (isAuthFailure(stderr)) reject(new Error(AUTH_ERROR));
      else reject(new Error(WRITE_ERROR));
    });
  });
  child.stdin.on?.("error", () => {});
  child.stdin.write(`${password}\n`);
  child.stdin.end();
  return finished.finally(() => {
    clearTimeout(timeout);
    child.stdin?.destroy?.();
  });
}

async function collectRelativeFiles(root) {
  const files = [];
  async function walk(directory, relative) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const next = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(join(directory, entry.name), next);
      else files.push(next);
    }
  }
  await walk(root, "");
  if (!files.length) throw new Error(WRITE_ERROR);
  return files;
}

export async function uploadBundle(
  { username, password, localDir, remoteDir },
  { spawnFn = spawn } = {},
) {
  const [exportRoot, folderName] = remoteDir.split("/").filter(Boolean);
  if (exportRoot !== "拾光导出" || !folderName) throw new Error(WRITE_ERROR);
  const files = await collectRelativeFiles(localDir);
  const directories = [
    ...new Set(
      files
        .map((file) => file.split("/").slice(0, -1).join("/"))
        .filter(Boolean),
    ),
  ];
  try {
    await runSmb(username, password, `mkdir ${quoteSmb(exportRoot)}`, spawnFn);
  } catch (error) {
    if (error instanceof Error && error.message === AUTH_ERROR) throw error;
  }
  await runSmb(
    username,
    password,
    [
      `cd ${quoteSmb(exportRoot)}`,
      `mkdir ${quoteSmb(folderName)}`,
      `cd ${quoteSmb(folderName)}`,
      "prompt OFF",
      `lcd ${quoteSmb(localDir)}`,
      ...directories.map((directory) => `mkdir ${quoteSmb(directory)}`),
      ...files.map((file) => `put ${quoteSmb(file)} ${quoteSmb(file)}`),
    ].join("; "),
    spawnFn,
  );
}

export async function exportPersonalFolder({
  jobIds,
  username,
  password,
  label,
  ip,
  spawnFn,
  now,
}) {
  assertExportAllowed(ip);
  const user = sanitizeNasUsername(username);
  if (typeof password !== "string" || !password || password.length > 256)
    throw new Error("请填写 NAS 密码。");
  getSmbConfig();
  const { job, sources, bundleDir } = await beginBundleExport(
    jobIds,
    "nas-export",
  );
  let settled = false;
  try {
    const remoteDir = buildRemoteFolder(label, now);
    await uploadBundle(
      {
        username: user,
        password,
        localDir: bundleDir,
        remoteDir,
      },
      spawnFn ? { spawnFn } : {},
    );
    await completeBundleExport(job, sources);
    settled = true;
    return {
      ok: true,
      id: job.id,
      destination: `个人文件夹/${remoteDir}/`,
    };
  } catch (error) {
    if (!settled) {
      if (error instanceof Error && error.message === AUTH_ERROR)
        recordAuthFailure(ip);
      await failBundleExport(job, sources, "导出到个人文件夹失败。");
    }
    throw error instanceof Error &&
      /NT_STATUS|\/home\/|\/volume/i.test(error.message)
      ? new Error(WRITE_ERROR)
      : error;
  }
}
