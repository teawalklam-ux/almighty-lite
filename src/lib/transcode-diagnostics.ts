export type TranscodeStage = "load" | "input" | "encode" | "output";
export type TranscodeContext = {
  stage: TranscodeStage;
  bytes: number;
  exitCode?: number;
  video?: string;
  audio?: string;
  duration?: string;
  reasons: string[];
};

export class TranscodeFailure extends Error {
  details: string;
  code?: string;
  inputCodec?: string;
  inputAudio?: string;
  constructor(message: string, details: string) {
    super(message);
    this.name = "TranscodeFailure";
    this.details = details;
  }
}

export function captureTranscodeLog(
  context: TranscodeContext,
  message: string,
) {
  if (!context.video && /^\s*Stream #\d+:\d+/.test(message)) {
    const codec = /Video:\s*([a-z0-9_]+)/i.exec(message)?.[1];
    const size = /\b([1-9]\d{1,4})x([1-9]\d{1,4})\b/.exec(message);
    const pixels = /\b(yuv\w+|rgb\w+|gbr\w+|nv12|p010le)\b/i.exec(message)?.[1];
    if (codec)
      context.video = [codec, size && `${size[1]}×${size[2]}`, pixels]
        .filter(Boolean)
        .join(" / ");
  }
  if (!context.audio && /^\s*Stream #\d+:\d+/.test(message)) {
    const codec = /Audio:\s*([a-z0-9_]+)/i.exec(message)?.[1];
    const rate = /\b(\d+) Hz\b/.exec(message)?.[1];
    if (codec)
      context.audio = [codec, rate && `${rate} Hz`].filter(Boolean).join(" / ");
  }
  context.duration ||= /^\s*Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(
    message,
  )?.[1];
  // Keep codec/IO failures, never metadata tags, titles, or file names.
  const technical = message
    .trim()
    .replace(/^(?:\/input\/input\.mp4|output\.mp4):\s*/, "");
  if (
    /^(?:\[[^\]]+\]\s*)?(?:Error\b|Invalid\b|Failed\b|Could not\b|Cannot\b|Unable\b|Unsupported\b|Unknown\b|Out of memory\b|Cannot allocate\b|Conversion failed\b)/i.test(
      technical,
    )
  ) {
    context.reasons.push(technical.slice(0, 240));
    if (context.reasons.length > 8) context.reasons.shift();
  }
}

export function transcodeFailure(
  error: unknown,
  context: TranscodeContext,
  fallback: string,
) {
  const raw = error instanceof Error ? error.message : String(error);
  const reason = [...context.reasons, raw].join("\n");
  let code = `${context.stage.toUpperCase()}_FAILED`;
  let message = fallback;
  if (
    /out of memory|memory access out of bounds|allocation|Cannot enlarge memory|Cannot allocate|bad_alloc|Aborted\(OOM\)/i.test(
      reason,
    )
  ) {
    code = "OUT_OF_MEMORY";
    message = "浏览器可用内存不足，请关闭其他标签页，或选择更低的分辨率。";
  } else if (context.stage === "load") {
    message = "转码组件加载失败，请检查网络并刷新页面重试。";
  } else if (
    /Invalid data|moov atom not found|does not contain any stream|matches no streams/i.test(
      reason,
    )
  ) {
    code = "INVALID_INPUT";
    message = "无法读取这个视频，文件可能已损坏或格式不受支持。";
  } else if (
    /Unknown encoder|Decoder .*not found|Unsupported codec|Not yet implemented in FFmpeg/i.test(
      reason,
    )
  ) {
    code = "UNSUPPORTED_CODEC";
    message = "当前转码组件不支持这个视频的编码，请展开错误详情。";
  } else if (context.stage === "input") {
    message = "浏览器无法读取所选视频，请重新选择文件后重试。";
  } else if (context.stage === "output") {
    message = "输出视频读取失败，请复制错误详情以定位原因。";
  } else {
    const exit =
      context.exitCode === undefined ? "" : `，退出码 ${context.exitCode}`;
    message = `转码未完成（编码阶段${exit}），请复制错误详情以定位原因。`;
  }
  const clean = (value: string) =>
    value
      .replace(/https?:\/\/[^\s)]+/gi, "[资源地址]")
      .replace(/(?:[A-Z]:[\\/]|\/input\/)[^\s:]+/gi, "[本地输入]")
      .replace(/0x[0-9a-f]+/gi, "[地址]")
      .slice(0, 500);
  const details = [
    `错误代码: ${code}`,
    `阶段: ${context.stage}`,
    `文件大小: ${context.bytes} bytes`,
    `退出码: ${context.exitCode ?? "未返回"}`,
    `视频: ${context.video ?? "未识别"}`,
    `音频: ${context.audio ?? "未识别或无音轨"}`,
    `时长: ${context.duration ?? "未识别"}`,
    "输入读取: WORKERFS（按需读取）",
    `错误摘要: ${clean(context.reasons.join("\n") || raw)}`,
  ].join("\n");
  const failure = new TranscodeFailure(message, details);
  failure.code = code;
  failure.inputCodec = context.video?.split(" / ")[0];
  failure.inputAudio = context.audio;
  return failure;
}
