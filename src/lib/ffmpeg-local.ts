import { FFmpeg, FFFSType } from "@ffmpeg/ffmpeg";
import { recordBrowserH264 } from "./browser-h264";
import {
  captureTranscodeLog,
  TranscodeFailure,
  transcodeFailure,
  type TranscodeContext,
} from "./transcode-diagnostics";
import {
  h264TranscodeArgs,
  transcodeArgs,
  type H264Quality,
  type H264Size,
  type TranscodeMode,
} from "./video-transcode";

let running = false;

async function loadFfmpeg(signal: AbortSignal) {
  const ffmpeg = new FFmpeg();
  const base = new URL(
    `${import.meta.env.BASE_URL}vendor/ffmpeg/esm/`,
    window.location.href,
  );
  const cancel = () => ffmpeg.terminate();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    await ffmpeg.load(
      {
        coreURL: new URL("ffmpeg-core.js", base).href,
        wasmURL: new URL("ffmpeg-core.wasm", base).href,
      },
      { signal },
    );
    signal.throwIfAborted();
    return ffmpeg;
  } catch (error) {
    ffmpeg.terminate();
    if (signal.aborted) throw new DOMException("已取消。", "AbortError");
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

async function runLocalTranscode(
  file: File,
  args: string[],
  onProgress: (progress: number) => void,
  signal: AbortSignal,
  failure: string,
) {
  if (running) throw new Error("另一个视频正在转码，请等待完成或先取消。");
  running = true;
  let ffmpeg: FFmpeg | undefined;
  const context: TranscodeContext = {
    stage: "load",
    bytes: file.size,
    reasons: [],
  };
  const log = ({ message }: { message: string }) => {
    captureTranscodeLog(context, message);
  };
  const report = ({ progress }: { progress: number }) => {
    onProgress(Math.round(Math.max(0, Math.min(0.99, progress)) * 100));
  };
  const cancel = () => {
    ffmpeg?.terminate();
  };
  try {
    ffmpeg = await loadFfmpeg(signal);
    signal.addEventListener("abort", cancel, { once: true });
    signal.throwIfAborted();
    ffmpeg.on("progress", report);
    ffmpeg.on("log", log);
    context.stage = "input";
    await ffmpeg.createDir("/input", { signal });
    signal.throwIfAborted();
    const mounted = await ffmpeg.mount(
      FFFSType.WORKERFS,
      {
        blobs: [{ name: "input.mp4", data: file }],
      },
      "/input",
    );
    if (!mounted) throw new Error("WORKERFS input mount failed");
    signal.throwIfAborted();
    onProgress(0);
    context.stage = "encode";
    const mountedArgs = args.map((value) =>
      value === "input.mp4" ? "/input/input.mp4" : value,
    );
    const code = await ffmpeg.exec(mountedArgs, undefined, { signal });
    context.exitCode = code;
    if (code !== 0) throw new Error("FFmpeg execution failed");
    context.stage = "output";
    const data = await ffmpeg.readFile("output.mp4", "binary", { signal });
    if (!(data instanceof Uint8Array) || !data.byteLength)
      throw new Error("转码没有生成视频。");
    // readFile transfers an ArrayBuffer from the worker; avoid another full copy.
    const buffer = data.buffer;
    if (!(buffer instanceof ArrayBuffer))
      throw new Error("Invalid output buffer");
    const bytes =
      data.byteOffset === 0 && data.byteLength === buffer.byteLength
        ? buffer
        : buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    return new Blob([bytes], { type: "video/mp4" });
  } catch (error) {
    if (ffmpeg) {
      ffmpeg.terminate();
    }
    if (signal.aborted) {
      throw new DOMException("已取消。", "AbortError");
    }
    throw transcodeFailure(error, context, failure);
  } finally {
    signal.removeEventListener("abort", cancel);
    ffmpeg?.off("progress", report);
    ffmpeg?.off("log", log);
    // Also release mounted Files, output FS, and the grown WASM heap on success.
    ffmpeg?.terminate();
    running = false;
  }
}

export async function transcodeLocalVideo(
  file: File,
  mode: TranscodeMode,
  onProgress: (progress: number) => void,
  signal: AbortSignal,
) {
  return runLocalTranscode(
    file,
    transcodeArgs(mode),
    onProgress,
    signal,
    mode === "copy"
      ? "这个视频不能原样装进 MP4。请改用保留画质转码。"
      : "视频转码失败，请尝试较小的视频或其他输出设置。",
  );
}

export async function transcodeToH264(
  file: File,
  quality: H264Quality,
  size: H264Size,
  onProgress: (progress: number) => void,
  signal: AbortSignal,
  onPhase?: (label: string) => void,
) {
  try {
    return await runLocalTranscode(
      file,
      h264TranscodeArgs(quality, size),
      onProgress,
      signal,
      "H.264 转码失败，请复制错误详情。",
    );
  } catch (error) {
    if (
      !(error instanceof TranscodeFailure) ||
      error.inputCodec !== "av1" ||
      !["UNSUPPORTED_CODEC", "INVALID_INPUT", "ENCODE_FAILED"].includes(
        error.code ?? "",
      )
    )
      throw error;
    signal.throwIfAborted();
    onPhase?.(
      "AV1 兼容转码：约等于视频时长，请保持页面在前台（最高 30 帧/秒）",
    );
    const recording = await recordBrowserH264(
      file,
      quality,
      size,
      Boolean(error.inputAudio),
      onProgress,
      signal,
    );
    signal.throwIfAborted();
    onPhase?.("正在整理 H.264 与 AAC 音轨");
    return runLocalTranscode(
      new File([recording], "input.mp4", { type: recording.type }),
      [
        "-i",
        "input.mp4",
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        quality === "high" ? "192k" : quality === "small" ? "128k" : "160k",
        "-movflags",
        "+faststart",
        "output.mp4",
      ],
      (value) => onProgress(95 + Math.round(value * 0.04)),
      signal,
      "H.264 音视频整理失败，请复制错误详情。",
    );
  }
}
