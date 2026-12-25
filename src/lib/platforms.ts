export type PlatformId =
  | "bilibili"
  | "douyin"
  | "xiaohongshu"
  | "kuaishou"
  | "weibo"
  | "instagram"
  | "unknown";

export type Platform = {
  id: PlatformId;
  name: string;
  short: string;
  hosts: string[];
  shortHosts: string[];
  color: string;
  status: "stable" | "beta";
};

export const platforms: Platform[] = [
  {
    id: "bilibili",
    name: "哔哩哔哩",
    short: "B",
    hosts: ["bilibili.com", "b23.tv"],
    shortHosts: ["b23.tv"],
    color: "#00aeec",
    status: "stable",
  },
  {
    id: "douyin",
    name: "抖音",
    short: "D",
    hosts: ["douyin.com", "iesdouyin.com"],
    shortHosts: ["v.douyin.com"],
    color: "#171717",
    status: "beta",
  },
  {
    id: "xiaohongshu",
    name: "小红书",
    short: "R",
    hosts: ["xiaohongshu.com", "xhslink.com", "xhslink.cn"],
    shortHosts: ["xhslink.com", "xhslink.cn"],
    color: "#ff2442",
    status: "beta",
  },
  {
    id: "kuaishou",
    name: "快手",
    short: "K",
    hosts: ["kuaishou.com"],
    shortHosts: ["v.kuaishou.com"],
    color: "#ff4f1f",
    status: "beta",
  },
  {
    id: "weibo",
    name: "微博",
    short: "W",
    hosts: ["weibo.com", "weibo.cn", "t.cn"],
    shortHosts: ["t.cn"],
    color: "#e6162d",
    status: "beta",
  },
  {
    id: "instagram",
    name: "Instagram",
    short: "I",
    hosts: ["instagram.com", "instagr.am"],
    shortHosts: ["instagr.am"],
    color: "#c13584",
    status: "beta",
  },
];

function hostAllowed(hostname: string, hosts: string[]) {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return hosts.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

const knownHosts = [...new Set(platforms.flatMap((platform) => platform.hosts))]
  .sort((a, b) => b.length - a.length)
  .map((host) => host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");
const sharedUrlPattern = new RegExp(
  `(?<![a-z0-9./@-])(?:https?:\\/\\/)?(?:[a-z0-9-]+\\.)*(?:${knownHosts})(?=[:\\/?#\\s<>"'，。；！、（）【】\\[\\]{}\\\\]|$)(?::(?:80|443))?(?:[/?#][^\\s<>"'，。；！、（）【】\\[\\]{}]*)?`,
  "gi",
);

export function detectPlatform(value: string): Platform | undefined {
  try {
    const host = new URL(extractSharedUrl(value)).hostname;
    return platforms.find((platform) => hostAllowed(host, platform.hosts));
  } catch {
    return undefined;
  }
}

export function extractSharedUrl(value: string) {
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
        platforms.some((platform) =>
          hostAllowed(parsed.hostname, platform.hosts),
        )
      )
        return parsed.href;
    } catch {
      // Continue scanning: copied share text can contain more than one token.
    }
  }
  return value.trim();
}

export function isHttpUrl(value: string) {
  try {
    const url = new URL(extractSharedUrl(value));
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
