import { buildCookieExtensionZip } from "./cookie-extension.mjs";
import {
  assertCookieSyncToken,
  deleteCookieFile,
  getCookieStatus,
  getCookieSyncTokenStatus,
  getEngineHealth,
  rotateCookieSyncToken,
  saveCookieFile,
  saveSyncedCookies,
} from "./engine.mjs";
import {
  cancelDownloadJob,
  createBatchArchive,
  createCaptureJob,
  createDownloadJob,
  getDownloadFile,
  getDownloadJob,
  streamDownloadFile,
} from "./jobs.mjs";
import { exportPersonalFolder } from "./nas-export.mjs";
import { planCaptures } from "../browser-extension/chrome/sniff-core.mjs";
import { resolveAccount, resolveMedia } from "./resolver.mjs";

function json(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(payload));
}

async function readBody(req, maxBytes = 16_384) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      size += Buffer.byteLength(chunk, "utf8");
      if (size > maxBytes) {
        reject(new Error("请求体过大。"));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

async function readJson(req, maxBytes) {
  const body = await readBody(req, maxBytes);
  try {
    return JSON.parse(body || "{}");
  } catch {
    throw new Error("请求内容不是有效 JSON。");
  }
}

function routeMatch(pathname, pattern) {
  const match = pattern.exec(pathname);
  return match ? match.groups || {} : null;
}

function clientIp(req) {
  return req.socket?.remoteAddress || "unknown";
}

const cookieSyncHits = new Map();

function allowCookieSync(ip) {
  const now = Date.now();
  const recent = (cookieSyncHits.get(ip) || []).filter(
    (time) => now - time < 60_000,
  );
  if (recent.length >= 12) return false;
  recent.push(now);
  cookieSyncHits.set(ip, recent);
  return true;
}

export async function handleApi(req, res) {
  const requestUrl = new URL(
    req.url || "/",
    `http://${req.headers.host || "localhost"}`,
  );
  const pathname = requestUrl.pathname;
  if (!pathname.startsWith("/api/")) return false;

  try {
    if (pathname === "/api/cookies/sync" && req.method === "POST") {
      if (!allowCookieSync(clientIp(req))) {
        json(res, 429, { error: "同步过于频繁，请稍后再试。" });
        return true;
      }
      const token =
        /^Bearer\s+([a-f0-9]{64})$/i.exec(
          String(req.headers.authorization || ""),
        )?.[1] || "";
      if (!(await assertCookieSyncToken(token))) {
        json(res, 403, { error: "同步口令无效。" });
        return true;
      }
      const body = await readJson(req, 2 * 1024 * 1024);
      await saveSyncedCookies(body?.platform, body?.cookies);
      json(res, 200, await getCookieStatus(body.platform));
      return true;
    }
    if (pathname === "/api/captures" && req.method === "POST") {
      if (!allowCookieSync(clientIp(req))) {
        json(res, 429, { error: "同步过于频繁，请稍后再试。" });
        return true;
      }
      const token =
        /^Bearer\s+([a-f0-9]{64})$/i.exec(
          String(req.headers.authorization || ""),
        )?.[1] || "";
      if (!(await assertCookieSyncToken(token))) {
        json(res, 403, { error: "同步口令无效。" });
        return true;
      }
      const body = await readJson(req, 1024 * 1024);
      const jobs = [];
      for (const item of planCaptures(body?.items))
        jobs.push(await createCaptureJob(item));
      json(res, 202, { jobs });
      return true;
    }
    if (
      req.headers["sec-fetch-site"] === "cross-site" ||
      (req.headers.origin &&
        new URL(req.headers.origin).host !== req.headers.host)
    ) {
      json(res, 403, { error: "不允许跨站调用本机工具接口。" });
      return true;
    }
    if (pathname === "/api/health" && req.method === "GET") {
      const health = await getEngineHealth();
      json(res, 200, {
        ok: true,
        engine: {
          ready: health.ready,
          ytDlp: { ready: health.ytDlp.ready, version: health.ytDlp.version },
          ffmpeg: {
            ready: health.ffmpeg.ready,
            version: health.ffmpeg.version,
          },
        },
      });
      return true;
    }
    if (pathname === "/api/resolve" && req.method === "POST") {
      const { url, access } = await readJson(req);
      json(res, 200, await resolveMedia(url, { access }));
      return true;
    }
    if (pathname === "/api/account" && req.method === "POST") {
      const { url, offset } = await readJson(req);
      json(res, 200, await resolveAccount(url, { offset: offset ?? 0 }));
      return true;
    }
    if (pathname === "/api/jobs" && req.method === "POST") {
      json(res, 202, await createDownloadJob(await readJson(req)));
      return true;
    }
    if (pathname === "/api/batches" && req.method === "POST") {
      json(res, 201, await createBatchArchive(await readJson(req, 128 * 1024)));
      return true;
    }
    if (pathname === "/api/exports/personal" && req.method === "POST") {
      const body = await readJson(req, 32 * 1024);
      const password = body.password;
      delete body.password;
      json(
        res,
        201,
        await exportPersonalFolder({
          jobIds: body.jobIds,
          username: body.username,
          password,
          label: body.label,
          ip: clientIp(req),
        }),
      );
      return true;
    }

    const jobFile = routeMatch(
      pathname,
      /^\/api\/jobs\/(?<id>[0-9a-f-]+)\/file$/i,
    );
    if (jobFile && req.method === "GET") {
      const file = getDownloadFile(jobFile.id);
      if (!file) json(res, 404, { error: "文件尚未准备好或已经过期。" });
      else await streamDownloadFile(req, res, file);
      return true;
    }
    const jobRoute = routeMatch(pathname, /^\/api\/jobs\/(?<id>[0-9a-f-]+)$/i);
    if (jobRoute && req.method === "GET") {
      const job = getDownloadJob(jobRoute.id);
      json(res, job ? 200 : 404, job || { error: "任务不存在或已经过期。" });
      return true;
    }
    if (jobRoute && req.method === "DELETE") {
      const job = await cancelDownloadJob(jobRoute.id);
      json(res, job ? 200 : 404, job || { error: "任务不存在或已经过期。" });
      return true;
    }

    const cookieRoute = routeMatch(
      pathname,
      /^\/api\/cookies\/(?<platform>[a-z]+)$/i,
    );
    if (cookieRoute && req.method === "GET") {
      json(res, 200, await getCookieStatus(cookieRoute.platform));
      return true;
    }
    if (cookieRoute && req.method === "PUT") {
      json(
        res,
        200,
        await saveCookieFile(
          cookieRoute.platform,
          await readBody(req, 2 * 1024 * 1024),
        ),
      );
      return true;
    }
    if (cookieRoute && req.method === "DELETE") {
      json(res, 200, await deleteCookieFile(cookieRoute.platform));
      return true;
    }
    if (pathname === "/api/cookies/sync-token" && req.method === "POST") {
      json(res, 200, await rotateCookieSyncToken());
      return true;
    }
    if (pathname === "/api/cookies/sync-token" && req.method === "GET") {
      json(res, 200, await getCookieSyncTokenStatus());
      return true;
    }
    if (pathname === "/api/cookies/sync-extension" && req.method === "GET") {
      const zip = await buildCookieExtensionZip();
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Length": zip.length,
        "Content-Disposition":
          'attachment; filename="shiguang-cookie-sync.zip"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(zip);
      return true;
    }

    json(res, 404, { error: "API 路径不存在。" });
    return true;
  } catch (error) {
    json(res, 400, {
      ...(typeof error?.code === "string" && /^[A-Z_]+$/.test(error.code)
        ? { code: error.code }
        : {}),
      error:
        error instanceof Error &&
        !/NT_STATUS|password=|--pw-fd|\/home\/|\/volume/i.test(error.message)
          ? error.message
          : "请求失败。",
    });
    return true;
  }
}
