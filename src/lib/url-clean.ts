import { extractSharedUrl, isHttpUrl } from "./platforms.ts";

const TRACKING_KEYS = new Set([
  "from",
  "spm",
  "share_token",
  "share_id",
  "share_channel",
  "xhsshare",
  "xsec_token",
  "xsec_source",
  "unique_k",
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "igsh",
  "si",
  "feature",
  "ref",
  "ref_src",
  "ref_url",
  "source",
  "app_platform",
  "launchid",
  "scene",
]);

function isTrackingKey(key: string) {
  const name = key.toLowerCase();
  return name.startsWith("utm_") || TRACKING_KEYS.has(name);
}

function firstGenericUrl(value: string) {
  const match = value.match(/https?:\/\/[^\s<>"'，。；！、）】]+/i);
  if (!match) return "";
  return match[0].replace(/[，。；！、）)\]】}>”’]+$/, "");
}

export function extractCandidateUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const shared = extractSharedUrl(trimmed);
  if (isHttpUrl(shared)) return shared;
  const generic = firstGenericUrl(trimmed);
  if (generic) return generic;
  if (/^[a-z0-9.-]+\.[a-z]{2,}([/:?#]|$)/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return "";
}

export function stripTrackingParams(input: string) {
  const raw = extractCandidateUrl(input);
  if (!raw) {
    throw new Error("没有识别到有效链接。请粘贴完整网址或带链接的分享文案。");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("链接格式无效，请检查后再试。");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("只处理 http 或 https 链接。");
  }
  const removed: string[] = [];
  for (const key of [...parsed.searchParams.keys()]) {
    if (!isTrackingKey(key)) continue;
    removed.push(key);
    parsed.searchParams.delete(key);
  }
  parsed.hash = "";
  return {
    original: raw,
    href: parsed.toString(),
    protocol: parsed.protocol.replace(":", ""),
    host: parsed.host,
    pathname: parsed.pathname,
    params: Object.fromEntries(parsed.searchParams.entries()),
    removed,
  };
}
