export const PLATFORM_RULES = [
  {
    id: "bilibili",
    name: "哔哩哔哩",
    hosts: ["bilibili.com", "b23.tv"],
    shortHosts: ["b23.tv"],
  },
  {
    id: "douyin",
    name: "抖音",
    hosts: ["douyin.com", "iesdouyin.com"],
    shortHosts: ["v.douyin.com"],
  },
  {
    id: "xiaohongshu",
    name: "小红书",
    hosts: ["xiaohongshu.com", "xhslink.com", "xhslink.cn"],
    shortHosts: ["xhslink.com", "xhslink.cn"],
  },
  {
    id: "kuaishou",
    name: "快手",
    hosts: ["kuaishou.com"],
    shortHosts: ["v.kuaishou.com"],
  },
  {
    id: "weibo",
    name: "微博",
    hosts: ["weibo.com", "weibo.cn", "t.cn"],
    shortHosts: ["t.cn"],
  },
  {
    id: "instagram",
    name: "Instagram",
    hosts: ["instagram.com", "instagr.am"],
    shortHosts: ["instagr.am"],
  },
];

function hostAllowed(hostname, hosts) {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return hosts.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

const knownHosts = [...new Set(PLATFORM_RULES.flatMap((rule) => rule.hosts))]
  .sort((a, b) => b.length - a.length)
  .map((host) => host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");
const sharedUrlPattern = new RegExp(
  `(?<![a-z0-9./@-])(?:https?:\\/\\/)?(?:[a-z0-9-]+\\.)*(?:${knownHosts})(?=[:\\/?#\\s<>"'，。；！、（）【】\\[\\]{}\\\\]|$)(?::(?:80|443))?(?:[/?#][^\\s<>"'，。；！、（）【】\\[\\]{}]*)?`,
  "gi",
);

export function extractSupportedUrl(value) {
  if (typeof value !== "string") return "";
  const matches = value.match(sharedUrlPattern) || [];
  for (const match of matches) {
    const cleaned = match
      .replace(/\\([&?=#])/g, "$1")
      .replace(/[，。；！、）)\]】}>”’]+$/, "");
    const candidate = /^https?:\/\//i.test(cleaned)
      ? cleaned
      : `https://${cleaned}`;
    try {
      const parsed = new URL(candidate);
      if (
        PLATFORM_RULES.some((rule) => hostAllowed(parsed.hostname, rule.hosts))
      )
        return parsed.href;
    } catch {
      // Continue scanning copied share text for the next supported URL.
    }
  }
  return value.trim();
}

function normalizePlatformUrl(parsed, platform) {
  if (platform.id === "douyin") {
    const workId =
      parsed.searchParams.get("modal_id") ||
      parsed.searchParams.get("aweme_id");
    if (workId && /^\d{10,24}$/.test(workId)) {
      return new URL(`https://www.douyin.com/video/${workId}`);
    }
  }
  return parsed;
}

export function douyinWorkId(value) {
  try {
    const parsed = value instanceof URL ? value : new URL(value);
    return (
      parsed.searchParams.get("modal_id") ||
      parsed.searchParams.get("aweme_id") ||
      parsed.pathname.match(
        /\/(?:share\/video|share\/note|video|note)\/(\d{10,24})/i,
      )?.[1] ||
      ""
    );
  } catch {
    return "";
  }
}

export function guestPageUrls(href, platformId) {
  const urls = [href];
  if (platformId !== "douyin") return urls;
  const id = douyinWorkId(href);
  if (!id) return urls;
  urls.push(
    `https://www.iesdouyin.com/share/video/${id}`,
    `https://www.iesdouyin.com/share/note/${id}`,
  );
  return [...new Set(urls)];
}

export function ytDlpSourceUrl(href, platformId, hasCookies = false) {
  if (hasCookies || platformId !== "douyin") return href;
  return (
    guestPageUrls(href, platformId).find((url) =>
      url.includes("iesdouyin.com/share/video"),
    ) || href
  );
}

export function inspectMediaUrl(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 8192) {
    throw new Error("链接为空或过长。");
  }

  let parsed;
  try {
    parsed = new URL(extractSupportedUrl(value));
  } catch {
    throw new Error("链接格式无效。");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("仅支持 http 或 https 链接。");
  }
  if (
    parsed.username ||
    parsed.password ||
    (parsed.port && !["80", "443"].includes(parsed.port))
  )
    throw new Error("链接不能包含凭据或自定义端口。");

  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const platform = PLATFORM_RULES.find((rule) =>
    hostAllowed(hostname, rule.hosts),
  );
  if (!platform) throw new Error("该域名不在已支持的平台白名单中。");
  return {
    parsed: normalizePlatformUrl(parsed, platform),
    platform,
    originalUrl: parsed.href,
  };
}

export function isCreatorHomePath(platformId, pathname) {
  if (platformId === "douyin")
    return /^\/(?:user|share\/user)\//.test(pathname);
  if (platformId === "xiaohongshu") return /^\/user\/profile\//.test(pathname);
  if (platformId === "instagram")
    return (
      /^\/[a-zA-Z0-9._]+\/?$/.test(pathname) &&
      !/^\/(?:p|reel|reels|tv|stories|explore|accounts)\/?$/i.test(pathname)
    );
  return false;
}

export function isPlatformId(value) {
  return PLATFORM_RULES.some((platform) => platform.id === value);
}
