import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Check,
  Download,
  FileImage,
  FileVideo,
  HardDrive,
  ChevronLeft,
  ChevronRight,
  Link2,
  LoaderCircle,
  LogIn,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { GlideSelect } from "../components/GlideSelect";
import { Field, Status, ToolFrame } from "../components/ToolFrame";
import { isAbortError, readApiJson } from "../lib/http";
import {
  detectPlatform,
  extractSharedUrl,
  isHttpUrl,
  platforms,
  type Platform,
} from "../lib/platforms";
import type { ToolDefinition } from "../lib/tools";

type MediaFormat = {
  id: string;
  label: string;
  detail: string;
  ext: string;
  size?: string;
};
type AccessMode = "auto" | "guest" | "authenticated";
type MediaResult = {
  id: string;
  sourceUrl: string;
  title: string;
  creator: string;
  duration: string;
  thumbnail?: string;
  platform: Platform["id"];
  formats: MediaFormat[];
  access?: "guest" | "authenticated";
  requestedAccess?: AccessMode;
  resolutionId?: string;
};
type DownloadJob = {
  id: string;
  state: "queued" | "running" | "completed" | "failed" | "cancelled";
  platform: string;
  preset: string;
  progress: number;
  filename?: string | null;
  error?: string | null;
  downloadUrl?: string | null;
};
type AccountEntry = {
  id: string;
  title: string;
  url: string;
  thumbnail?: string | null;
  creator: string;
  timestamp?: number | null;
};
type AccountResult = {
  platform: Platform["id"];
  title: string;
  creator: string;
  entries: AccountEntry[];
  sourceUrl?: string;
  offset: number;
  pageSize: number;
  hasPrevious: boolean;
  hasNext: boolean;
};

type CookieState = {
  configured?: boolean;
  updatedAt?: string | null;
  count?: number;
  authState?: string;
  authExpiresAt?: string | null;
};

function cookieHint(platform: Platform) {
  if (platform.id === "douyin")
    return "公开视频可先直接解析；需要登录时导入 Cookie";
  if (platform.id === "xiaohongshu")
    return "公开图文可先直接解析；主页或失败后再导入 Cookie";
  if (platform.id === "bilibili")
    return "公开稿件可先直接解析；大会员高码率可导入 Cookie";
  return "需要登录时，导入该平台的 Netscape cookies.txt";
}

function formatStamp(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", { hour12: false });
}

function cookieStatusText(platform: Platform, status: CookieState) {
  if (!status.configured || status.authState === "missing")
    return cookieHint(platform);
  const expiry = formatStamp(status.authExpiresAt);
  const written = formatStamp(status.updatedAt);
  const prefix = written ? `上次写入 ${written}。` : "";
  if (status.authState === "expired")
    return `${prefix}登录 Cookie 已过期，请重新导出并更新 cookies.txt。`;
  if (status.authState === "expiring")
    return `${prefix}登录 Cookie 将在 ${expiry} 前后到期，请及时更新 cookies.txt。`;
  if (status.authState === "session")
    return `${prefix}已导入会话 Cookie，有效性以平台实际响应为准；失效后请更新 cookies.txt。`;
  if (status.authState === "anonymous")
    return `${prefix}文件里未识别到登录 Cookie，请从已登录的平台重新导出 cookies.txt。`;
  if (status.authState === "valid" && expiry)
    return `${prefix}登录 Cookie 的文件到期时间为 ${expiry}；有效性以平台实际响应为准。`;
  return `${prefix}Cookie 已保存，有效性以平台实际响应为准。`;
}

function CookieControl({
  platform,
}: {
  platform: Platform | null | undefined;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<CookieState>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const configured = Boolean(status.configured);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (!platform) {
        setStatus({});
        return;
      }
      try {
        const response = await fetch(`/api/cookies/${platform.id}`, {
          signal: controller.signal,
        });
        const payload = await readApiJson<CookieState>(response);
        if (!controller.signal.aborted) setStatus(payload);
      } catch (error) {
        if (!isAbortError(error)) setStatus({});
      }
    }
    setMessage("");
    load();
    const onFocus = () => {
      if (!controller.signal.aborted) load();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      controller.abort();
      window.removeEventListener("focus", onFocus);
    };
  }, [platform]);
  async function save(file?: File) {
    if (!file || !platform) return;
    setBusy(true);
    setMessage("");
    try {
      if (file.size > 2 * 1024 * 1024)
        throw new Error("Cookie 文件不能超过 2 MB。");
      const response = await fetch(`/api/cookies/${platform.id}`, {
        method: "PUT",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: await file.text(),
      });
      await readApiJson(response);
      const next = await fetch(`/api/cookies/${platform.id}`);
      setStatus(await readApiJson<CookieState>(next));
      setMessage("Cookie 已安全保存到 NAS 数据卷。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Cookie 导入失败。");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  async function remove() {
    if (!platform || !window.confirm(`删除${platform.name}的 Cookie？`)) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/cookies/${platform.id}`, {
        method: "DELETE",
      });
      await readApiJson(response);
      setStatus({ configured: false, authState: "missing", count: 0 });
      setMessage("Cookie 已删除。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "删除失败。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cookie-control">
      {platform && (
        <input
          ref={input}
          className="sr-only"
          type="file"
          accept=".txt,text/plain"
          aria-label="Netscape Cookie 文件"
          onChange={(event) => save(event.target.files?.[0])}
        />
      )}
      <div>
        <span>
          {configured ? <Check size={15} /> : <LogIn size={15} />}
          {platform
            ? `${platform.name} ${configured ? "Cookie 已配置" : "可选 Cookie"}`
            : "Cookie 验证"}
        </span>
        <small>
          {platform
            ? cookieStatusText(platform, status)
            : "先填写作品或主页链接以识别平台，再导入该平台的 cookies.txt。"}
        </small>
      </div>
      <button
        className="secondary-action"
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy || !platform}
      >
        {busy ? <LoaderCircle className="spin" size={15} /> : <Upload size={15} />}
        {configured ? "更新 Cookie" : "导入 Cookie"}
      </button>
      {platform && configured && (
        <button
          className="icon-action danger"
          type="button"
          onClick={remove}
          aria-label={`删除${platform.name} Cookie`}
          disabled={busy}
        >
          <Trash2 size={16} />
        </button>
      )}
      <p className="cookie-sharing-note">
        当前实例按平台共用 Cookie；导入、更新或删除会影响所有访问者。
      </p>
      <p>
        在浏览器登录目标平台，导出 Netscape 格式的 cookies.txt 后在这里导入。
        Cookie 仅保存到 NAS，不在页面回显；过期后点击「更新 Cookie」重新导入。
      </p>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

function useJobPolling(
  job: DownloadJob | null,
  onUpdate: (job: DownloadJob) => void,
) {
  useEffect(() => {
    if (!job || !["queued", "running"].includes(job.state)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/jobs/${job.id}`, {
          signal: controller.signal,
        });
        onUpdate(await readApiJson<DownloadJob>(response));
      } catch (error) {
        if (!isAbortError(error)) return;
      }
    }, 800);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [job, onUpdate]);
}

function JobPanel({
  job,
  onUpdate,
}: {
  job: DownloadJob;
  onUpdate: (job: DownloadJob) => void;
}) {
  async function cancel() {
    const response = await fetch(`/api/jobs/${job.id}`, { method: "DELETE" });
    onUpdate(await readApiJson<DownloadJob>(response));
  }
  return (
    <div className={`media-job media-job--${job.state}`}>
      <div>
        <strong>
          {job.state === "completed"
            ? "文件已就绪"
            : job.state === "failed"
              ? "任务失败"
              : job.state === "cancelled"
                ? "任务已取消"
                : "NAS 正在处理"}
        </strong>
        <span>{Math.round(job.progress || 0)}%</span>
      </div>
      <i>
        <b style={{ width: `${job.progress || 0}%` }} />
      </i>
      {job.error && <p>{job.error}</p>}
      <div className="action-row">
        {job.downloadUrl && (
          <a
            className="primary-action"
            href={job.downloadUrl}
            download={job.filename || undefined}
          >
            <Download size={17} />
            保存文件
          </a>
        )}
        {["queued", "running"].includes(job.state) && (
          <button className="secondary-action" onClick={cancel}>
            <X size={16} />
            取消
          </button>
        )}
      </div>
    </div>
  );
}

function SingleCollector({ tool }: { tool: ToolDefinition }) {
  const [url, setUrl] = useState("");
  const [access, setAccess] = useState<AccessMode>("auto");
  const [result, setResult] = useState<MediaResult | null>(null);
  const [job, setJob] = useState<DownloadJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const platform = useMemo(() => detectPlatform(url), [url]);
  useJobPolling(job, setJob);
  async function resolve(event: FormEvent) {
    event.preventDefault();
    setError("");
    setResult(null);
    setJob(null);
    if (!isHttpUrl(url) || !platform) {
      setError("请输入受支持平台的完整作品链接。");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: extractSharedUrl(url), access }),
      });
      const payload = await readApiJson<MediaResult>(response);
      setResult(payload);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "解析失败。");
    } finally {
      setBusy(false);
    }
  }
  async function createJob(preset: string) {
    if (!result) return;
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: result.sourceUrl,
          preset,
          access: result.requestedAccess ?? access,
          resolutionId: result.resolutionId,
        }),
      });
      const payload = await readApiJson<DownloadJob>(response);
      setJob(payload);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "任务创建失败，请检查 NAS 连接。",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <ToolFrame
      tool={tool}
      note="默认先尝试公开访问，失败后再尝试已导入的 Cookie。需要账号权限或更高清晰度时，可选择使用已导入 Cookie 解析。媒体地址失效时会自动刷新一次。"
    >
      <div className="media-workspace">
        <form className="media-resolver" onSubmit={resolve}>
          <Field label="作品分享链接">
            <div className="url-input">
              <Link2 size={20} />
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="粘贴 B站、抖音公开视频、小红书图文等作品链接"
              />
              <button type="submit" disabled={busy}>
                {busy ? <LoaderCircle className="spin" size={17} /> : "解析"}
              </button>
            </div>
          </Field>
          <Field
            label="访问方式"
            hint="公开内容可先直接解析；私密作品或会员画质需要当前账号拥有访问权限。"
          >
            <GlideSelect
              value={access}
              disabled={busy}
              onChange={(event) => {
                setAccess(event.target.value as AccessMode);
                setResult(null);
                setError("");
              }}
            >
              <option value="auto">自动：公开访问优先</option>
              <option value="guest">仅公开访问（不使用 Cookie）</option>
              <option value="authenticated">使用已导入 Cookie</option>
            </GlideSelect>
          </Field>
          <div className="platform-hints">
            {platforms.map((item) => (
              <span
                className={platform?.id === item.id ? "is-active" : ""}
                key={item.id}
              >
                {item.name}
              </span>
            ))}
          </div>
          {error && <Status tone="error">{error}</Status>}
          <CookieControl key={platform?.id ?? "unknown"} platform={platform} />
        </form>
        {result ? (
          <div className="media-result">
            <div className="media-cover">
              {result.thumbnail ? (
                <img src={result.thumbnail} alt={result.title} />
              ) : (
                <FileVideo size={42} />
              )}
            </div>
            <div className="media-copy">
              <span>
                {platforms.find((item) => item.id === result.platform)?.name} ·{" "}
                {result.duration}
              </span>
              <h2>{result.title}</h2>
              <p>{result.creator}</p>
              {result.access && (
                <small>
                  {result.access === "guest"
                    ? "已通过公开访问解析，无需 Cookie"
                    : "已使用导入的 Cookie 解析"}
                </small>
              )}
            </div>
            <div className="format-grid">
              {result.formats.map((format) => (
                <button
                  key={format.id}
                  disabled={Boolean(
                    busy || (job && ["queued", "running"].includes(job.state)),
                  )}
                  onClick={() => createJob(format.id)}
                >
                  <span>
                    {format.id === "cover" || format.id === "images" ? (
                      <FileImage size={19} />
                    ) : (
                      <FileVideo size={19} />
                    )}
                  </span>
                  <strong>{format.label}</strong>
                  <small>
                    {format.detail}
                    {format.size ? ` · ${format.size}` : ""}
                  </small>
                  <Download size={17} />
                </button>
              ))}
            </div>
            {job && <JobPanel job={job} onUpdate={setJob} />}
            <button
              className="quiet-action"
              onClick={() => {
                setResult(null);
                setJob(null);
                setUrl("");
              }}
            >
              <RotateCcw size={16} />
              解析另一个作品
            </button>
          </div>
        ) : (
          <div className="media-empty">
            <FileVideo size={34} />
            <strong>等待作品链接</strong>
            <span>公开内容可先解析再下载；需要登录时导入 Cookie，失效后更新文件。</span>
          </div>
        )}
      </div>
    </ToolFrame>
  );
}

function AccountCollector({ tool }: { tool: ToolDefinition }) {
  const archiveRef = useRef<HTMLDivElement>(null);
  const cancellingJobs = useRef(new Set<string>());
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [account, setAccount] = useState<AccountResult | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [preset, setPreset] = useState("auto");
  const [jobs, setJobs] = useState<Record<string, DownloadJob>>({});
  const [archive, setArchive] = useState<DownloadJob | null>(null);
  const [nasUser, setNasUser] = useState("");
  const [nasPassword, setNasPassword] = useState("");
  const [nasDestination, setNasDestination] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const platform = useMemo(() => detectPlatform(url), [url]);

  useEffect(() => {
    const active = Object.entries(jobs).filter(([, job]) =>
      ["queued", "running"].includes(job.state),
    );
    if (!active.length) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const updates = await Promise.all(
        active.map(async ([entryId, activeJob]) => {
          try {
            const response = await fetch(`/api/jobs/${activeJob.id}`, {
              signal: controller.signal,
            });
            return [entryId, await readApiJson<DownloadJob>(response)] as const;
          } catch (error) {
            if (isAbortError(error)) return [entryId, activeJob] as const;
            return [entryId, activeJob] as const;
          }
        }),
      );
      setJobs((current) => ({ ...current, ...Object.fromEntries(updates) }));
    }, 900);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [jobs]);

  async function loadAccount(offset: number, reset: boolean) {
    setError("");
    setArchive(null);
    setNasDestination("");
    if (reset) {
      setAccount(null);
      setJobs({});
    }
    setBusy(true);
    try {
      const response = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: reset
            ? extractSharedUrl(url)
            : account?.sourceUrl || extractSharedUrl(url),
          offset,
        }),
      });
      const payload = await readApiJson<AccountResult>(response);
      setAccount(payload);
      setSelected(payload.entries.map((entry) => entry.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "账号解析失败。");
    } finally {
      setBusy(false);
    }
  }
  async function inspect(event: FormEvent) {
    event.preventDefault();
    if (
      !platform ||
      !["douyin", "xiaohongshu", "instagram"].includes(platform.id)
    ) {
      setError("请输入抖音、小红书或 Instagram 创作者主页链接。");
      return;
    }
    await loadAccount(0, true);
  }
  async function createOne(entry: AccountEntry) {
    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: entry.url, preset }),
      });
      const payload = await readApiJson<DownloadJob>(response);
      setJobs((current) => ({ ...current, [entry.id]: payload }));
      return true;
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "任务创建失败，请检查 NAS 连接。",
      );
      return false;
    }
  }
  async function cancelJob(entryId: string, jobId: string) {
    if (cancellingJobs.current.has(jobId)) return;
    cancellingJobs.current.add(jobId);
    setCancellingId(jobId);
    try {
      const response = await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
      const payload = await readApiJson<DownloadJob>(response);
      setJobs((current) => ({ ...current, [entryId]: payload }));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "取消失败，请检查 NAS 连接。",
      );
    } finally {
      cancellingJobs.current.delete(jobId);
      setCancellingId((current) => (current === jobId ? null : current));
    }
  }
  async function startBatch() {
    if (!account) return;
    setError("");
    setArchive(null);
    setNasDestination("");
    const entries = account.entries.filter((entry) =>
      selected.includes(entry.id),
    );
    if (!entries.length) {
      setError("请至少选择一条作品。");
      return;
    }
    setBusy(true);
    try {
      const results = await Promise.all(
        entries
          .filter(
            (entry) =>
              !jobs[entry.id] ||
              ["failed", "cancelled"].includes(jobs[entry.id].state),
          )
          .map(createOne),
      );
      if (results.every(Boolean)) {
        window.requestAnimationFrame(() =>
          archiveRef.current?.scrollIntoView({
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches
              ? "auto"
              : "smooth",
            block: "start",
          }),
        );
      }
    } finally {
      setBusy(false);
    }
  }
  function completedJobIds() {
    if (!account) return [];
    return account.entries
      .filter((entry) => selected.includes(entry.id))
      .map((entry) => jobs[entry.id])
      .filter((job) => job?.state === "completed")
      .map((job) => job.id);
  }
  async function createArchive() {
    if (!account) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobIds: completedJobIds() }),
      });
      const payload = await readApiJson<DownloadJob>(response);
      setArchive(payload);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "归档失败，请检查 NAS 连接后重试。",
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveToNas(event: FormEvent) {
    event.preventDefault();
    if (!account) return;
    const password = nasPassword;
    setNasPassword("");
    setBusy(true);
    setError("");
    setNasDestination("");
    try {
      const response = await fetch("/api/exports/personal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobIds: completedJobIds(),
          username: nasUser,
          password,
          label: account.creator || account.title,
        }),
      });
      const payload = await readApiJson<{ destination?: string }>(response);
      setNasDestination(payload.destination || "");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "保存到 NAS 失败，请检查用户名、密码和网络后重试。",
      );
    } finally {
      setBusy(false);
    }
  }
  const selectedJobs =
    account?.entries
      .filter((entry) => selected.includes(entry.id))
      .map((entry) => jobs[entry.id])
      .filter(Boolean) || [];
  const allComplete =
    selected.length > 0 &&
    selectedJobs.length === selected.length &&
    selectedJobs.every((job) => job.state === "completed");
  const completedCount = selectedJobs.filter(
    (job) => job.state === "completed",
  ).length;
  const failedCount = selectedJobs.filter((job) =>
    ["failed", "cancelled"].includes(job.state),
  ).length;
  const runningCount = selectedJobs.filter(
    (job) => job.state === "running",
  ).length;
  const queuedCount = selectedJobs.filter(
    (job) => job.state === "queued",
  ).length;
  const settledCount = completedCount + failedCount;
  const progressPercent = selected.length
    ? Math.round((settledCount / selected.length) * 100)
    : 0;
  const progressLabel = failedCount
    ? `部分任务失败 · 成功 ${completedCount} / ${selected.length} · 失败 ${failedCount}`
    : allComplete
      ? `采集任务已完成 · ${completedCount} / ${selected.length}`
      : runningCount || queuedCount
        ? `正在采集 · 完成 ${completedCount} / ${selected.length} · 运行 ${runningCount} · 排队 ${queuedCount}`
        : `等待开始 · 0 / ${selected.length}`;
  return (
    <ToolFrame
      tool={tool}
      note="Beta：每次读取抖音、小红书或 Instagram 主页的 20 条作品，可前后翻页。平台未提供下一页或触发风控时会停止；Instagram 主页通常需要先导入有效 Cookie。"
    >
      <div className="account-workspace">
        <form className="media-resolver" onSubmit={inspect}>
          <Field label="创作者主页链接">
            <div className="url-input">
              <Link2 size={20} />
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="粘贴抖音、小红书或 Instagram 主页链接"
              />
              <button type="submit" disabled={busy}>
                {busy ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  "读取作品"
                )}
              </button>
            </div>
          </Field>
          {error && <Status tone="error">{error}</Status>}
          <CookieControl key={platform?.id ?? "unknown"} platform={platform} />
        </form>
        {account && (
          <>
            <div className="batch-toolbar">
              <div>
                <strong>{account.title}</strong>
                <span>
                  已选择 {selected.length} / {account.entries.length}
                </span>
              </div>
              <Field label="采集内容">
                <GlideSelect
                  value={preset}
                  onChange={(event) => setPreset(event.target.value)}
                >
                  <option value="auto">自动识别图片 / 视频</option>
                  <option value="best">最佳视频</option>
                  <option value="audio">仅音频</option>
                  <option value="cover">作品封面</option>
                  <option value="images">图文图片包</option>
                </GlideSelect>
              </Field>
              <div className="batch-selection-actions" aria-label="批量选择">
                <button
                  className="secondary-action"
                  type="button"
                  disabled={busy || selected.length === account.entries.length}
                  onClick={() =>
                    setSelected(account.entries.map((entry) => entry.id))
                  }
                >
                  全选
                </button>
                <button
                  className="secondary-action"
                  type="button"
                  disabled={busy || !selected.length}
                  onClick={() => setSelected([])}
                >
                  全不选
                </button>
              </div>
              <button
                className="primary-action"
                disabled={busy || !selected.length}
                onClick={startBatch}
              >
                {busy ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <Download size={17} />
                )}
                开始 {selected.length} 个任务
              </button>
            </div>
            <div className="account-pagination" aria-label="作品分页">
              <button
                className="secondary-action"
                type="button"
                disabled={busy || !account.hasPrevious}
                onClick={() =>
                  loadAccount(Math.max(0, account.offset - 20), false)
                }
              >
                <ChevronLeft size={16} />
                向前采集（20 条）
              </button>
              <span>
                当前第 {account.offset + 1}–
                {account.offset + account.entries.length} 条
              </span>
              <button
                className="secondary-action"
                type="button"
                disabled={busy || !account.hasNext}
                onClick={() => loadAccount(account.offset + 20, false)}
              >
                向后采集（20 条）
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="account-grid">
              {account.entries.map((entry) => {
                const job = jobs[entry.id];
                const checked = selected.includes(entry.id);
                return (
                  <article
                    className={checked ? "is-selected" : ""}
                    key={entry.id}
                  >
                    <label>
                      <input
                        type="checkbox"
                        aria-label={`选择 ${entry.title}`}
                        checked={checked}
                        onChange={() =>
                          setSelected((items) =>
                            checked
                              ? items.filter((id) => id !== entry.id)
                              : [...items, entry.id],
                          )
                        }
                      />
                      <span aria-hidden="true">
                        <Check size={14} />
                      </span>
                    </label>
                    {entry.thumbnail ? (
                      <img src={entry.thumbnail} alt="" />
                    ) : (
                      <div className="account-placeholder">
                        <FileVideo />
                      </div>
                    )}
                    <div>
                      <strong>{entry.title}</strong>
                      <small>
                        {entry.timestamp
                          ? new Date(entry.timestamp * 1000).toLocaleDateString(
                              "zh-CN",
                            )
                          : entry.creator}
                      </small>
                      {job && (
                        <span className={`mini-job mini-job--${job.state}`}>
                          {job.state === "completed"
                            ? "已完成"
                            : job.state === "failed"
                              ? "失败"
                              : `${Math.round(job.progress)}%`}
                        </span>
                      )}
                      {job && ["failed", "cancelled"].includes(job.state) && (
                        <button onClick={() => createOne(entry)}>重试</button>
                      )}
                      {job && ["queued", "running"].includes(job.state) && (
                        <button
                          disabled={cancellingId === job.id}
                          onClick={() => cancelJob(entry.id, job.id)}
                        >
                          {cancellingId === job.id ? "取消中" : "取消任务"}
                        </button>
                      )}
                      {job?.error && <small>{job.error}</small>}
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="archive-bar" ref={archiveRef}>
              <div className="batch-progress" aria-live="polite">
                <div>
                  <span>采集任务完成情况</span>
                  <strong>{progressPercent}%</strong>
                </div>
                <div
                  className="batch-progress__track"
                  role="progressbar"
                  aria-label="采集任务完成情况"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progressPercent}
                  aria-valuetext={progressLabel}
                >
                  <i
                    style={{ transform: `scaleX(${progressPercent / 100})` }}
                  />
                </div>
                <small>{progressLabel}</small>
              </div>
              <div className="archive-bar__head">
                <div>
                  <Archive size={20} />
                  <span>
                    <strong>批量归档</strong>
                    <small>
                      图文按作品分文件夹，不再套娃压缩。也可保存到 NAS
                      个人文件夹。
                    </small>
                  </span>
                </div>
                {archive?.downloadUrl ? (
                  <a
                    className="primary-action"
                    href={archive.downloadUrl}
                    download="account-archive.zip"
                  >
                    <Download size={17} />
                    下载归档
                  </a>
                ) : (
                  <button
                    className="primary-action"
                    disabled={!allComplete || busy}
                    onClick={createArchive}
                  >
                    <Archive size={17} />
                    生成 ZIP
                  </button>
                )}
              </div>
              <form className="nas-export" onSubmit={saveToNas}>
                <div className="nas-export__fields">
                  <Field label="NAS 用户名">
                    <input
                      value={nasUser}
                      autoComplete="username"
                      spellCheck={false}
                      onChange={(event) => setNasUser(event.target.value)}
                      placeholder="个人文件夹账号"
                    />
                  </Field>
                  <Field label="NAS 密码">
                    <input
                      type="password"
                      value={nasPassword}
                      autoComplete="off"
                      onChange={(event) => setNasPassword(event.target.value)}
                      placeholder="不会保存在浏览器或 NAS 应用数据中"
                    />
                  </Field>
                  <button
                    className="primary-action"
                    type="submit"
                    disabled={!allComplete || busy || !nasUser || !nasPassword}
                  >
                    <HardDrive size={17} />
                    存到 NAS
                  </button>
                </div>
                <p className="nas-export__hint">
                  仅用于本次写入个人文件夹，不会保存或写入日志。文件出现在
                  个人文件夹/拾光导出/。
                </p>
              </form>
              {nasDestination && (
                <Status tone="success">已保存到 {nasDestination}</Status>
              )}
            </div>
          </>
        )}
      </div>
    </ToolFrame>
  );
}

export default function MediaTools({ tool }: { tool: ToolDefinition }) {
  return tool.id === "account-collector" ? (
    <AccountCollector tool={tool} />
  ) : (
    <SingleCollector tool={tool} />
  );
}
