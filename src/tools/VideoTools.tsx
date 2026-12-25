import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, Upload } from "lucide-react";
import { GlideSelect } from "../components/GlideSelect";
import { Field, Status, ToolFrame } from "../components/ToolFrame";
import { isAbortError } from "../lib/http";
import { copyText } from "../lib/clipboard";
import { TranscodeFailure } from "../lib/transcode-diagnostics";
import { downloadBlob, formatBytes, stem } from "../lib/files";
import { transcodeLocalVideo, transcodeToH264 } from "../lib/ffmpeg-local";
import type {
  H264Quality,
  H264Size,
  TranscodeMode,
} from "../lib/video-transcode";
import type { ToolDefinition } from "../lib/tools";

const MAX_BYTES = 1024 * 1024 * 1024;

export default function VideoTools({ tool }: { tool: ToolDefinition }) {
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<TranscodeMode>("quality");
  const [quality, setQuality] = useState<H264Quality>("standard");
  const [size, setSize] = useState<H264Size>("original");
  const h264 = tool.id === "video-h264";
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [errorDetails, setErrorDetails] = useState("");
  const [copyMessage, setCopyMessage] = useState("");

  useEffect(() => () => abort.current?.abort(), []);

  function choose(next?: File) {
    if (!next) return;
    if (
      !next.type.startsWith("video/") &&
      !/\.(mp4|mov|mkv|webm|m4v)$/i.test(next.name)
    ) {
      setError("请选择视频文件。");
      return;
    }
    if (next.size > MAX_BYTES) {
      setError("浏览器内转码目前支持 1 GB 以内的视频。");
      return;
    }
    setError("");
    setErrorDetails("");
    setCopyMessage("");
    setMessage("");
    setFile(next);
  }

  async function start() {
    if (!file || busy) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError("");
    setErrorDetails("");
    setCopyMessage("");
    setMessage("");
    setProgress(0);
    setPhase("正在加载转码组件");
    try {
      const blob = h264
        ? await transcodeToH264(
            file,
            quality,
            size,
            (value) => {
              setPhase((phase) =>
                phase === "正在加载转码组件" ? "正在转码" : phase,
              );
              setProgress(value);
            },
            controller.signal,
            setPhase,
          )
        : await transcodeLocalVideo(
            file,
            mode,
            (value) => {
              setPhase((phase) =>
                phase === "正在加载转码组件" ? "正在转码" : phase,
              );
              setProgress(value);
            },
            controller.signal,
          );
      downloadBlob(blob, `${stem(file.name)}.mp4`);
      setProgress(100);
      setPhase("");
      setMessage(
        h264
          ? `已生成 ${formatBytes(blob.size)} 的 H.264 MP4，文件没有离开这台浏览器。`
          : `已生成 ${formatBytes(blob.size)} 的 MP4，文件没有离开这台浏览器。`,
      );
    } catch (caught) {
      if (!isAbortError(caught)) {
        setError(caught instanceof Error ? caught.message : "转码失败。");
        if (caught instanceof TranscodeFailure) setErrorDetails(caught.details);
      }
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  return (
    <ToolFrame
      tool={tool}
      note={
        h264
          ? "转码在当前浏览器完成，视频不会上传到 NAS。输出 H.264 和 AAC，分辨率只缩小、不放大。AV1 自动使用浏览器兼容转码，最高 30 帧/秒，耗时约等于视频时长，请保持页面在前台。兼容模式按画质档设置码率。字幕不会写入结果。"
          : "转码在当前浏览器完成，视频不会上传到 NAS。保留画质不缩小分辨率，使用 x264 CRF 18。仅换封装不重新编码；音轨或字幕不兼容 MP4 时请改用保留画质。"
      }
    >
      <Field label="视频文件">
        <input
          ref={input}
          className="sr-only"
          type="file"
          accept="video/*,.mkv,.webm,.mov,.m4v"
          onChange={(event) => choose(event.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
        >
          <Upload size={16} />
          {file ? file.name : "选择视频"}
        </button>
        {file && <small>{formatBytes(file.size)}</small>}
      </Field>
      {h264 ? (
        <>
          <Field label="画质">
            <GlideSelect
              value={quality}
              disabled={busy}
              onChange={(event) =>
                setQuality(event.target.value as H264Quality)
              }
            >
              <option value="high">较高</option>
              <option value="standard">标准</option>
              <option value="small">较小</option>
            </GlideSelect>
            <small>
              {quality === "high"
                ? "CRF 20，细节更多，体积较大"
                : quality === "small"
                  ? "CRF 28，优先减小体积"
                  : "CRF 23，适合日常分享"}
            </small>
          </Field>
          <Field label="分辨率">
            <GlideSelect
              value={size}
              disabled={busy}
              onChange={(event) => setSize(event.target.value as H264Size)}
            >
              <option value="original">原尺寸</option>
              <option value="1080">不超过 1080p</option>
              <option value="720">不超过 720p</option>
            </GlideSelect>
            <small>
              {size === "1080"
                ? "宽高不超过 1920×1080"
                : size === "720"
                  ? "宽高不超过 1280×720"
                  : "保持原分辨率，只把奇数边长收成偶数"}
            </small>
          </Field>
        </>
      ) : (
        <Field label="方式">
          <GlideSelect
            value={mode}
            disabled={busy}
            onChange={(event) => setMode(event.target.value as TranscodeMode)}
          >
            <option value="quality">保留画质转码</option>
            <option value="copy">仅换封装</option>
          </GlideSelect>
        </Field>
      )}
      {busy && (
        <div className="progress-block" aria-live="polite">
          <div>
            <span>{phase || "正在转码"}</span>
            <strong>{progress}%</strong>
          </div>
          <i>
            <b style={{ width: `${progress}%` }} />
          </i>
        </div>
      )}
      <div className="action-row">
        <button type="button" onClick={start} disabled={!file || busy}>
          {busy ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <Download size={16} />
          )}
          开始转码
        </button>
        {busy && (
          <button
            type="button"
            className="secondary-action"
            onClick={() => abort.current?.abort()}
          >
            取消
          </button>
        )}
      </div>
      {error && <Status tone="error">{error}</Status>}
      {errorDetails && (
        <details>
          <summary>错误详情</summary>
          <p>以下信息仅在本机显示，不包含文件名或视频内容，可复制用于排查。</p>
          <textarea
            aria-label="转码错误详情"
            readOnly
            value={errorDetails}
            rows={9}
            style={{ width: "100%" }}
          />
          <button
            type="button"
            className="secondary-action"
            onClick={async () => {
              try {
                await copyText(errorDetails);
                setCopyMessage("错误详情已复制。");
              } catch (error) {
                setCopyMessage(
                  error instanceof Error
                    ? error.message
                    : "复制失败，请手动选择详情复制。",
                );
              }
            }}
          >
            复制错误详情
          </button>
          {copyMessage && <p role="status">{copyMessage}</p>}
        </details>
      )}
      {message && <Status>{message}</Status>}
    </ToolFrame>
  );
}
