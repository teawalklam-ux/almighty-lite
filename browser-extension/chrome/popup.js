import {
  cookieQueryDomain,
  isSyncToken,
  mapChromeCookies,
  normalizeBaseUrl,
  platformForHostname,
} from "./sync-core.mjs";

const baseInput = document.querySelector("#base");
const tokenInput = document.querySelector("#token");
const status = document.querySelector("#status");
const labels = {
  valid: "有效",
  expiring: "即将过期",
  expired: "已过期",
  session: "会话",
  anonymous: "未见登录 Cookie",
  missing: "空",
};

function show(message, isError = false) {
  status.textContent = message;
  status.className = isError ? "error" : "";
}

async function ensureOrigin(base) {
  const pattern = `${base}/*`;
  if (await chrome.permissions.contains({ origins: [pattern] })) return true;
  return chrome.permissions.request({ origins: [pattern] });
}

const stored = await chrome.storage.local.get(["base", "token"]);
baseInput.value = stored.base || "";
tokenInput.value = stored.token || "";
const captureList = document.querySelector("#captures");
let pendingCaptures = [];

function renderCaptures(items) {
  pendingCaptures = Array.isArray(items) ? items : [];
  captureList.replaceChildren();
  if (!pendingCaptures.length) {
    const empty = document.createElement("li");
    empty.textContent = "还没有。先打开作品页并播放。";
    captureList.append(empty);
    return;
  }
  for (const item of pendingCaptures) {
    const row = document.createElement("li");
    row.textContent = item.label || "媒体";
    captureList.append(row);
  }
}

renderCaptures((await chrome.storage.session.get("captures")).captures);

document.querySelector("#save").addEventListener("click", async () => {
  try {
    const base = normalizeBaseUrl(baseInput.value);
    const token = tokenInput.value.trim();
    if (!isSyncToken(token)) throw new Error("同步口令应为 64 位十六进制。");
    if (!(await ensureOrigin(base)))
      throw new Error("未授予访问拾光地址的权限。");
    await chrome.storage.local.set({ base, token });
    baseInput.value = base;
    show("已保存。打开已登录的平台页面后再同步。");
  } catch (error) {
    show(error instanceof Error ? error.message : "保存失败。", true);
  }
});

document.querySelector("#sync").addEventListener("click", async () => {
  try {
    const base = normalizeBaseUrl(baseInput.value);
    const token = tokenInput.value.trim();
    if (!isSyncToken(token)) throw new Error("先填写同步口令。");
    if (!(await ensureOrigin(base)))
      throw new Error("未授予访问拾光地址的权限。");
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    let hostname = "";
    try {
      hostname = tab?.url ? new URL(tab.url).hostname : "";
    } catch {
      hostname = "";
    }
    const platform = platformForHostname(hostname);
    const domain = cookieQueryDomain(hostname);
    if (!platform || !domain)
      throw new Error(
        "当前页面不是已支持的平台。请打开抖音、小红书、哔哩哔哩、快手、微博或 Instagram。",
      );
    const cookies = mapChromeCookies(await chrome.cookies.getAll({ domain }));
    if (!cookies.length)
      throw new Error("这个网站没有可读 Cookie。请确认已经登录。");
    const response = await fetch(`${base}/api/cookies/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ platform, cookies }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "同步失败。");
    await chrome.storage.local.set({ base, token });
    show(`已同步。登录态：${labels[payload.authState] || "已保存"}。`);
  } catch (error) {
    show(error instanceof Error ? error.message : "同步失败。", true);
  }
});

document.querySelector("#clear").addEventListener("click", async () => {
  await chrome.storage.session.set({ captures: [] });
  renderCaptures([]);
});

document.querySelector("#send").addEventListener("click", async () => {
  try {
    const ready = pendingCaptures.filter((item) => item?.url && item.kind);
    if (!ready.length) throw new Error("还没有可发送的媒体。");
    const base = normalizeBaseUrl(baseInput.value);
    const token = tokenInput.value.trim();
    if (!isSyncToken(token)) throw new Error("先填写同步口令。");
    if (!(await ensureOrigin(base)))
      throw new Error("未授予访问拾光地址的权限。");
    const response = await fetch(`${base}/api/captures`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        items: ready.slice(0, 8).map((item) => ({
          url: item.url,
          referer: item.referer || "",
          contentType: item.contentType || "",
          size: item.size || 0,
        })),
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "发送失败。");
    const count = Array.isArray(payload.jobs) ? payload.jobs.length : 0;
    show(`已交给拾光下载 ${count} 个文件。`);
  } catch (error) {
    show(error instanceof Error ? error.message : "发送失败。", true);
  }
});
