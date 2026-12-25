const AUTH_COOKIE_NAMES = {
  bilibili: ["SESSDATA"],
  douyin: ["sessionid", "sessionid_ss"],
  xiaohongshu: ["web_session"],
  kuaishou: ["passToken", "kuaishou.server.web_st"],
  weibo: ["SUB"],
  instagram: ["sessionid"],
};

const EXPIRING_WINDOW_SECONDS = 48 * 60 * 60;
const MAX_COOKIES = 180;

export function parseNetscape(contents) {
  if (typeof contents !== "string") return [];
  const cookies = [];
  for (const rawLine of contents.split(/\r?\n/)) {
    const httpOnly = rawLine.startsWith("#HttpOnly_");
    const line = httpOnly ? rawLine.slice("#HttpOnly_".length) : rawLine;
    if (!line || line.startsWith("#")) continue;
    const parts = line.split("\t");
    if (parts.length !== 7) continue;
    const [domain, subdomains, path, secure, expires, name, value] = parts;
    if (!domain || !name || /[\r\n\t;]/.test(`${name}${value}`)) continue;
    const expiry = Number(expires);
    cookies.push({
      domain,
      includeSubdomains: subdomains === "TRUE",
      path: path || "/",
      secure: secure === "TRUE",
      expires: expiry > 0 ? expiry : 0,
      name,
      value,
      httpOnly,
    });
  }
  return cookies;
}

export function serializeNetscape(cookies) {
  const lines = ["# Netscape HTTP Cookie File"];
  for (const cookie of cookies) {
    const prefix = cookie.httpOnly ? "#HttpOnly_" : "";
    lines.push(
      [
        `${prefix}${cookie.domain}`,
        cookie.includeSubdomains ? "TRUE" : "FALSE",
        cookie.path || "/",
        cookie.secure ? "TRUE" : "FALSE",
        String(cookie.expires || 0),
        cookie.name,
        cookie.value,
      ].join("\t"),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function cookieHeader(contents, url, nowSeconds = Date.now() / 1000) {
  const parsed = new URL(url);
  const hostname = parsed.hostname.toLowerCase();
  return parseNetscape(contents)
    .filter((cookie) => {
      const host = cookie.domain.replace(/^\./, "").toLowerCase();
      const domainOk =
        hostname === host ||
        (cookie.includeSubdomains && hostname.endsWith(`.${host}`));
      const path = cookie.path || "/";
      const pathOk =
        parsed.pathname === path ||
        parsed.pathname.startsWith(path.endsWith("/") ? path : `${path}/`);
      return (
        domainOk &&
        pathOk &&
        (!cookie.secure || parsed.protocol === "https:") &&
        (!cookie.expires || cookie.expires > nowSeconds)
      );
    })
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");
}

export function cookieHostAllowed(cookieDomain, allowedHosts) {
  const host = String(cookieDomain || "")
    .replace(/^\./, "")
    .toLowerCase();
  if (!host || !/^[a-z0-9.-]+$/.test(host) || host.startsWith("."))
    return false;
  return allowedHosts.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

function cookieKey(cookie) {
  return `${cookie.domain.replace(/^\./, "").toLowerCase()}\t${cookie.path}\t${cookie.name}`;
}

function requestAllowsDomain(cookieHost, requestHost) {
  return requestHost === cookieHost || requestHost.endsWith(`.${cookieHost}`);
}

function parseSetCookie(header, requestUrl, allowedHosts, nowSeconds) {
  if (typeof header !== "string" || !header || header.length > 8192)
    return null;
  const segments = header
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!segments.length) return null;
  const separator = segments[0].indexOf("=");
  if (separator <= 0) return null;
  const name = segments[0].slice(0, separator).trim();
  const value = segments[0].slice(separator + 1).trim();
  if (
    !name ||
    name.length > 128 ||
    value.length > 8192 ||
    /[\r\n\t;]/.test(`${name}${value}`)
  )
    return null;

  let domainAttribute = "";
  let path = "/";
  let secure = false;
  let httpOnly = false;
  let maxAge = null;
  let expiresAt = null;
  for (const segment of segments.slice(1)) {
    const splitAt = segment.indexOf("=");
    const key = (splitAt === -1 ? segment : segment.slice(0, splitAt))
      .trim()
      .toLowerCase();
    const attribute = splitAt === -1 ? "" : segment.slice(splitAt + 1).trim();
    if (key === "domain")
      domainAttribute = attribute.replace(/^\./, "").toLowerCase();
    else if (key === "path") path = attribute || "/";
    else if (key === "secure") secure = true;
    else if (key === "httponly") httpOnly = true;
    else if (key === "max-age") maxAge = Number(attribute);
    else if (key === "expires") {
      const time = Date.parse(attribute);
      if (!Number.isNaN(time)) expiresAt = Math.floor(time / 1000);
    }
  }
  if (!path.startsWith("/")) return null;

  const requestHost = requestUrl.hostname.toLowerCase();
  const hostOnly = !domainAttribute;
  const host = hostOnly ? requestHost : domainAttribute;
  if (!cookieHostAllowed(host, allowedHosts)) return null;
  if (!hostOnly && !requestAllowsDomain(host, requestHost)) return null;

  let expires = 0;
  let remove = false;
  if (maxAge !== null && !Number.isNaN(maxAge)) {
    if (maxAge <= 0) remove = true;
    else expires = Math.floor(nowSeconds + maxAge);
  } else if (expiresAt) {
    if (expiresAt <= nowSeconds) remove = true;
    else expires = expiresAt;
  }

  return {
    remove,
    cookie: {
      domain: hostOnly ? host : `.${host}`,
      includeSubdomains: !hostOnly,
      path,
      secure,
      expires,
      name,
      value,
      httpOnly,
    },
  };
}

export function mergeSetCookies(
  contents,
  setCookies,
  requestUrl,
  allowedHosts,
  nowSeconds = Date.now() / 1000,
) {
  const url = requestUrl instanceof URL ? requestUrl : new URL(requestUrl);
  const cookies = parseNetscape(contents);
  let changed = false;
  const headers = (
    Array.isArray(setCookies) ? setCookies : [setCookies]
  ).filter((header) => typeof header === "string");
  for (const header of headers) {
    const parsed = parseSetCookie(header, url, allowedHosts, nowSeconds);
    if (!parsed) continue;
    const index = cookies.findIndex(
      (cookie) => cookieKey(cookie) === cookieKey(parsed.cookie),
    );
    if (parsed.remove) {
      if (index >= 0) {
        cookies.splice(index, 1);
        changed = true;
      }
      continue;
    }
    if (index >= 0) {
      const previous = cookies[index];
      const next = parsed.cookie;
      if (serializeNetscape([previous]) !== serializeNetscape([next])) {
        cookies[index] = next;
        changed = true;
      }
    } else if (cookies.length < MAX_COOKIES) {
      cookies.push(parsed.cookie);
      changed = true;
    }
  }
  return {
    contents: changed ? serializeNetscape(cookies) : contents,
    changed,
  };
}

export function extensionCookiesToNetscape(
  cookies,
  allowedHosts,
  nowSeconds = Date.now() / 1000,
) {
  if (!Array.isArray(cookies) || cookies.length > 100)
    throw new Error("Cookie 数量无效。");
  const kept = [];
  for (const cookie of cookies) {
    if (!cookie || typeof cookie !== "object") continue;
    const name = String(cookie.name || "");
    const value = String(cookie.value ?? "");
    const path = String(cookie.path || "/");
    const domainRaw = String(cookie.domain || "")
      .trim()
      .toLowerCase();
    if (
      !name ||
      name.length > 128 ||
      value.length > 8192 ||
      /[\r\n\t;]/.test(`${name}${value}`) ||
      !path.startsWith("/") ||
      !cookieHostAllowed(domainRaw, allowedHosts)
    )
      continue;
    const host = domainRaw.replace(/^\./, "");
    const hostOnly = cookie.hostOnly !== false && !domainRaw.startsWith(".");
    const expires = Number(cookie.expires);
    if (expires > 0 && expires <= nowSeconds) continue;
    kept.push({
      domain: hostOnly ? host : `.${host}`,
      includeSubdomains: !hostOnly,
      path,
      secure: Boolean(cookie.secure),
      expires: expires > 0 ? Math.floor(expires) : 0,
      name,
      value,
      httpOnly: Boolean(cookie.httpOnly),
    });
  }
  if (!kept.length) throw new Error("没有可保存的本平台 Cookie。");
  return serializeNetscape(kept);
}

export function summarizeCookies(
  contents,
  platformId,
  nowSeconds = Date.now() / 1000,
) {
  const names = AUTH_COOKIE_NAMES[platformId] || [];
  const all = parseNetscape(contents);
  const live = all.filter(
    (cookie) => !cookie.expires || cookie.expires > nowSeconds,
  );
  const auth = live.filter((cookie) => names.includes(cookie.name));
  const summary = { count: live.length, authExpiresAt: null };
  if (!all.length) return { ...summary, authState: "missing" };
  if (!auth.length) {
    const hadAuth = all.some((cookie) => names.includes(cookie.name));
    return { ...summary, authState: hadAuth ? "expired" : "anonymous" };
  }
  const dated = auth
    .map((cookie) => cookie.expires)
    .filter((expires) => expires > 0);
  if (!dated.length) return { ...summary, authState: "session" };
  const earliest = Math.min(...dated);
  const authExpiresAt = new Date(earliest * 1000).toISOString();
  if (earliest <= nowSeconds + EXPIRING_WINDOW_SECONDS)
    return { ...summary, authState: "expiring", authExpiresAt };
  return { ...summary, authState: "valid", authExpiresAt };
}
