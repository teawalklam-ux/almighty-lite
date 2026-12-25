import type { H264Quality, H264Size } from "./video-transcode";
import { TranscodeFailure } from "./transcode-diagnostics";

type CapturableVideo = HTMLVideoElement & { captureStream?: () => MediaStream };

// MediaRecorder and element capture work on private LAN HTTP, unlike WebCodecs.
export async function recordBrowserH264(
  file: File,
  quality: H264Quality,
  size: H264Size,
  requireAudio: boolean,
  onProgress: (value: number) => void,
  signal: AbortSignal,
) {
  const video = document.createElement("video") as CapturableVideo;
  const canvas = document.createElement("canvas");
  let captured: MediaStream | undefined;
  let visual: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let frameId: number | undefined;
  let objectUrl: string | undefined;
  let cancel: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    signal.throwIfAborted();
    if (
      typeof MediaRecorder === "undefined" ||
      !video.captureStream ||
      !canvas.captureStream ||
      !video.requestVideoFrameCallback
    )
      throw new Error(
        "浏览器不支持本机 AV1 兼容转码，请使用最新版桌面 Chrome 或 Edge。",
      );
    const mimeType = [
      "video/mp4;codecs=avc1.420028,mp4a.40.2",
      "video/mp4;codecs=avc1.640028,mp4a.40.2",
      "video/webm;codecs=h264,opus",
    ].find((mime) => MediaRecorder.isTypeSupported(mime));
    if (!mimeType) throw new Error("浏览器未提供 H.264 录制编码器。");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    objectUrl = URL.createObjectURL(file);
    await new Promise<void>((resolve, reject) => {
      cancel = () => reject(new DOMException("已取消。", "AbortError"));
      signal.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(
        () => reject(new Error("浏览器读取 AV1 视频超时。")),
        30000,
      );
      video.onloadeddata = () => resolve();
      video.onerror = () =>
        reject(
          new Error(
            `浏览器无法解码 AV1 视频（媒体错误 ${video.error?.code ?? "未知"}）。`,
          ),
        );
      video.src = objectUrl!;
    });
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel!);
    signal.throwIfAborted();
    if (
      !video.videoWidth ||
      !video.videoHeight ||
      !Number.isFinite(video.duration) ||
      video.duration <= 0
    )
      throw new Error("无法读取 AV1 视频的尺寸或时长。");
    const scale =
      size === "original"
        ? 1
        : Math.min(
            1,
            (size === "1080" ? 1920 : 1280) / video.videoWidth,
            (size === "1080" ? 1080 : 720) / video.videoHeight,
          );
    canvas.width = Math.max(2, Math.floor((video.videoWidth * scale) / 2) * 2);
    canvas.height = Math.max(
      2,
      Math.floor((video.videoHeight * scale) / 2) * 2,
    );
    const painter = canvas.getContext("2d");
    if (!painter) throw new Error("浏览器无法创建视频画布。");
    visual = canvas.captureStream(30);
    captured = video.captureStream();
    const audio = captured.getAudioTracks();
    if (requireAudio && !audio.length)
      throw new Error("浏览器未能读取原音轨，已停止以避免导出无声视频。");
    const stream = new MediaStream([...visual.getVideoTracks(), ...audio]);
    const bitsPerPixel =
      quality === "high" ? 4 : quality === "small" ? 1.2 : 2.5;
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: Math.max(
        500000,
        Math.round(canvas.width * canvas.height * bitsPerPixel),
      ),
      audioBitsPerSecond:
        quality === "high" ? 192000 : quality === "small" ? 128000 : 160000,
    });
    const chunks: Blob[] = [];
    const result = await new Promise<Blob>((resolve, reject) => {
      cancel = () => reject(new DOMException("已取消。", "AbortError"));
      signal.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(
        () => reject(new Error("AV1 兼容转码未能继续，请保持页面在前台。")),
        Math.max(60000, video.duration * 1500 + 30000),
      );
      recorder!.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder!.onerror = (event) =>
        reject(
          (event as Event & { error?: Error }).error ??
            new Error("浏览器 H.264 编码器报错。"),
        );
      recorder!.onstop = () => {
        const output = new Blob(chunks, { type: recorder!.mimeType });
        if (output.size) resolve(output);
        else reject(new Error("浏览器没有生成 H.264 视频。"));
      };
      video.onerror = () =>
        reject(
          new Error(
            `AV1 播放解码失败（媒体错误 ${video.error?.code ?? "未知"}）。`,
          ),
        );
      video.onended = () => {
        if (recorder?.state !== "inactive") recorder?.stop();
      };
      const draw = () => {
        try {
          painter.drawImage(video, 0, 0, canvas.width, canvas.height);
          onProgress(
            Math.min(94, Math.round((video.currentTime / video.duration) * 94)),
          );
          if (!video.ended) frameId = video.requestVideoFrameCallback(draw);
        } catch (error) {
          reject(error);
        }
      };
      recorder!.start(1000);
      draw();
      video.play().catch(reject);
    });
    signal.throwIfAborted();
    return result;
  } catch (error) {
    if (signal.aborted) throw new DOMException("已取消。", "AbortError");
    const reason = error instanceof Error ? error.message : String(error);
    const failure = new TranscodeFailure(
      `AV1 兼容转码失败：${reason}`,
      `错误代码: BROWSER_AV1_FAILED\n阶段: browser\n文件大小: ${file.size} bytes\n视频: av1\n错误摘要: ${reason}`,
    );
    failure.code = "BROWSER_AV1_FAILED";
    failure.inputCodec = "av1";
    throw failure;
  } finally {
    clearTimeout(timer);
    if (cancel) signal.removeEventListener("abort", cancel);
    if (frameId !== undefined) video.cancelVideoFrameCallback(frameId);
    if (recorder && recorder.state !== "inactive") recorder.stop();
    visual?.getTracks().forEach((track) => track.stop());
    captured?.getTracks().forEach((track) => track.stop());
    video.pause();
    video.onloadeddata = video.onended = video.onerror = null;
    video.removeAttribute("src");
    video.load();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    canvas.width = canvas.height = 0;
  }
}
