const PLATFORM_HOSTS = [
  ["iesdouyin.com", "douyin"],
  ["douyin.com", "douyin"],
  ["xiaohongshu.com", "xiaohongshu"],
  ["xhslink.com", "xiaohongshu"],
  ["xhslink.cn", "xiaohongshu"],
  ["bilibili.com", "bilibili"],
  ["b23.tv", "bilibili"],
  ["kuaishou.com", "kuaishou"],
  ["weibo.com", "weibo"],
  ["weibo.cn", "weibo"],
  ["t.cn", "weibo"],
  ["instagram.com", "instagram"],
  ["instagr.am", "instagram"],
];

function matchHost(hostname) {
  const host = String(hostname || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return (
    PLATFORM_HOSTS.filter(
      ([domain]) => host === domain || host.endsWith(`.${domain}`),
    ).sort((left, right) => right[0].length - left[0].length)[0] || null
  );
}

export function platformForHostname(hostname) {
  return matchHost(hostname)?.[1] || null;
}

export function cookieQueryDomain(hostname) {
  return matchHost(hostname)?.[0] || null;
}

export function normalizeBaseUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || "").trim());
  } catch {
    throw new Error("拾光地址无效。");
  }
  if (!["http:", "https:"].includes(parsed.protocol))
    throw new Error("只支持 http 或 https 地址。");
  if (parsed.username || parsed.password)
    throw new Error("地址不能包含账号或密码。");
  return `${parsed.protocol}//${parsed.host}`;
}

export function isSyncToken(value) {
  return /^[a-f0-9]{64}$/i.test(String(value || "").trim());
}

export function mapChromeCookies(cookies) {
  if (!Array.isArray(cookies)) return [];
  return cookies.slice(0, 100).map((cookie) => ({
    domain: cookie.domain,
    name: cookie.name,
    value: cookie.value,
    path: cookie.path || "/",
    secure: Boolean(cookie.secure),
    httpOnly: Boolean(cookie.httpOnly),
    expires: cookie.expirationDate ? Math.floor(cookie.expirationDate) : 0,
    hostOnly: Boolean(cookie.hostOnly),
  }));
}
