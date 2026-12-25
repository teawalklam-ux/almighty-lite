export type TranscodeMode = "quality" | "copy";
export type H264Quality = "high" | "standard" | "small";
export type H264Size = "original" | "1080" | "720";

const input = "input.mp4";
const output = "output.mp4";

const h264Quality = {
  high: { crf: "20", audio: "192k", preset: "medium" },
  standard: { crf: "23", audio: "160k", preset: "medium" },
  small: { crf: "28", audio: "128k", preset: "veryfast" },
} as const;

export function h264ScaleFilter(size: H264Size) {
  if (size === "original") return "scale=trunc(iw/2)*2:trunc(ih/2)*2";
  const [width, height] = size === "1080" ? [1920, 1080] : [1280, 720];
  return `scale=w='min(iw,${width})':h='min(ih,${height})':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2`;
}

export function h264TranscodeArgs(quality: H264Quality, size: H264Size) {
  const preset = h264Quality[quality];
  return [
    "-i",
    input,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-vf",
    h264ScaleFilter(size),
    "-c:v",
    "libx264",
    "-crf",
    preset.crf,
    "-preset",
    preset.preset,
    "-pix_fmt",
    "yuv420p",
    "-profile:v",
    "high",
    "-tag:v",
    "avc1",
    "-c:a",
    "aac",
    "-b:a",
    preset.audio,
    "-movflags",
    "+faststart",
    output,
  ];
}

export function transcodeArgs(mode: TranscodeMode) {
  if (mode === "copy") {
    return [
      "-i",
      input,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      output,
    ];
  }
  // CRF 18 and no scale keep the source resolution. Preset medium is the
  // speed ceiling in the browser; a slower preset only helps a little.
  return [
    "-i",
    input,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-c:v",
    "libx264",
    "-crf",
    "18",
    "-preset",
    "medium",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "256k",
    "-movflags",
    "+faststart",
    output,
  ];
}
