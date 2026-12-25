const messages = {
  AUTH_REQUIRED:
    "平台要求登录。请导入该平台的 cookies.txt，再选择使用已导入 Cookie 解析。",
  ACCESS_DENIED:
    "平台拒绝访问，可能是网络出口、地区或访问限制。可稍后重试；需要登录的内容请导入有效 Cookie。",
  RATE_LIMITED: "平台请求过于频繁，请稍后重试。",
  NETWORK_ERROR: "无法连接媒体平台，请检查 NAS 网络后重试。",
  TIMEOUT: "平台响应超时，请稍后重试。",
  NO_MEDIA:
    "页面未返回可下载媒体，请检查作品链接；需要登录的内容请导入有效 Cookie 后重新解析。",
  UNSUPPORTED: "当前下载引擎暂不支持这个作品链接。",
  MEDIA_URL_EXPIRED: "媒体地址已失效，请重新解析作品后下载。",
  EXTRACTION_FAILED:
    "平台解析失败，可能是页面结构变化或访问限制。请检查作品链接；需要登录时导入或更新 Cookie 后重试。",
};

export class MediaError extends Error {
  constructor(code, message = messages[code], options) {
    super(message, options);
    this.name = "MediaError";
    this.code = code;
  }
}

export function validateAccess(access = "auto") {
  if (!["auto", "guest", "authenticated"].includes(access))
    throw new Error("未知访问方式，请选择自动、仅公开访问或使用已导入 Cookie。");
  return access;
}

export function isCancelled(error, signal) {
  return signal?.aborted || error?.name === "AbortError";
}

export function normalizeMediaError(error) {
  if (error instanceof MediaError || isCancelled(error)) return error;
  // Inspect upstream errors locally; never return their URLs, headers or stderr.
  const raw = `${error?.stderr || ""}\n${error?.message || ""}`;
  let code = "EXTRACTION_FAILED";
  if (error?.statusCode === 429 || /429|too many requests/i.test(raw))
    code = "RATE_LIMITED";
  else if (/ENOSPC/i.test(raw))
    return new MediaError("STORAGE_FULL", "NAS 空间不足，请释放空间后重试。");
  else if (/EACCES|EPERM|EROFS|EIO|EMFILE/i.test(raw))
    return new MediaError(
      "STORAGE_ERROR",
      "无法读写任务文件，请检查 NAS 存储权限与磁盘状态。",
    );
  else if (/timed out|timeout|ETIMEDOUT|超时/i.test(raw)) code = "TIMEOUT";
  else if (
    /ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|network is unreachable/i.test(
      raw,
    )
  )
    code = "NETWORK_ERROR";
  else if (/unsupported url/i.test(raw)) code = "UNSUPPORTED";
  else if (
    error?.statusCode === 401 ||
    /sign in|login required|log in|not logged|authentication|fresh cookies|登录/i.test(
      raw,
    )
  )
    code = "AUTH_REQUIRED";
  else if (error?.statusCode === 403 || /403|forbidden/i.test(raw))
    code = "ACCESS_DENIED";
  else if (
    /no video formats|requested format|未返回.*媒体|未返回.*格式/i.test(raw)
  )
    code = "NO_MEDIA";
  return new MediaError(code);
}

export async function withMediaAccess(
  operation,
  {
    access = "auto",
    hasSavedCookies = false,
    signal,
    preferAuthenticated = false,
  } = {},
) {
  validateAccess(access);
  if (access === "authenticated" && !hasSavedCookies)
    throw new MediaError(
      "AUTH_REQUIRED",
      "尚未导入该平台 Cookie。可先选择公开访问，或导入 cookies.txt 后重试。",
    );
  const attempts =
    access === "authenticated" ||
    (access === "auto" && preferAuthenticated && hasSavedCookies)
      ? ["authenticated"]
      : access === "auto" && hasSavedCookies
        ? ["guest", "authenticated"]
        : ["guest"];
  for (const [index, mode] of attempts.entries()) {
    signal?.throwIfAborted();
    try {
      return await operation(mode);
    } catch (error) {
      if (isCancelled(error, signal)) throw error;
      const normalized = normalizeMediaError(error);
      if (
        index === attempts.length - 1 ||
        ![
          "AUTH_REQUIRED",
          "ACCESS_DENIED",
          "NO_MEDIA",
          "EXTRACTION_FAILED",
        ].includes(normalized.code)
      )
        throw normalized;
    }
  }
}

export function isExpiredMediaError(error) {
  return (
    [401, 403, 404, 410].includes(error?.statusCode) ||
    error?.code === "MEDIA_URL_EXPIRED"
  );
}

export async function downloadWithRefresh({
  initialMedia,
  loadMedia,
  download,
  beforeRefresh,
  signal,
}) {
  signal?.throwIfAborted();
  const media = initialMedia || (await loadMedia());
  try {
    return await download(media);
  } catch (error) {
    if (isCancelled(error, signal) || !isExpiredMediaError(error)) throw error;
    signal?.throwIfAborted();
    await beforeRefresh?.();
    // Refresh the post once, not the same expired signed media URL repeatedly.
    return download(await loadMedia());
  }
}
