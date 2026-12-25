import test from "node:test";
import assert from "node:assert/strict";
import {
  captureTranscodeLog,
  transcodeFailure,
} from "../src/lib/transcode-diagnostics.ts";

test("encoding failures preserve native exit and stream details without input metadata", () => {
  const context = {
    stage: "encode",
    bytes: 121634816,
    exitCode: 1,
    reasons: [],
  };
  for (const line of [
    "Input #0, mov,mp4, from '/input/input.mp4':",
    "    title: private-family-video.mp4 Video: private_data",
    "  Duration: 00:01:23.45, start: 0.0",
    "  Stream #0:0: Video: hevc (Main 10), yuv420p10le, 3840x2160",
    "  Stream #0:1: Audio: aac (LC), 48000 Hz, stereo",
    "Error while opening encoder for output stream #0:0 - invalid parameters",
  ])
    captureTranscodeLog(context, line);
  const error = transcodeFailure(
    new Error("FFmpeg execution failed"),
    context,
    "fallback",
  );
  assert.match(error.message, /退出码 1/);
  assert.match(error.details, /hevc \/ 3840×2160 \/ yuv420p10le/);
  assert.match(error.details, /aac \/ 48000 Hz/);
  assert.match(error.details, /Error while opening encoder/);
  assert.doesNotMatch(error.details, /private-family-video|private_data/);
});

test("known allocation errors are identified and ordinary FFmpeg abort logs are not mistaken for OOM", () => {
  const context = {
    stage: "encode",
    bytes: 121634816,
    exitCode: -1,
    reasons: [],
  };
  const memory = transcodeFailure(
    new Error("RuntimeError: memory access out of bounds"),
    context,
    "fallback",
  );
  assert.match(memory.message, /内存不足/);
  assert.match(memory.details, /OUT_OF_MEMORY/);
  const unknown = transcodeFailure("Aborted()", context, "fallback");
  assert.match(unknown.details, /ENCODE_FAILED/);
  assert.doesNotMatch(unknown.message, /内存不足/);
});

test("output IO failures preserve their stage and redact resource locations", () => {
  const context = {
    stage: "output",
    bytes: 121634816,
    exitCode: 0,
    reasons: [],
  };
  const error = transcodeFailure(
    "FS error at https://media.example/private.mp4",
    context,
    "fallback",
  );
  assert.match(error.message, /输出视频读取失败/);
  assert.match(error.details, /OUTPUT_FAILED/);
  assert.match(error.details, /退出码: 0/);
  assert.doesNotMatch(error.details, /media.example|private.mp4/);
});

test("invalid mounted input diagnostics retain the decoder reason after the virtual path", () => {
  const context = { stage: "encode", bytes: 11, exitCode: 1, reasons: [] };
  captureTranscodeLog(
    context,
    "/input/input.mp4: Invalid data found when processing input",
  );
  const error = transcodeFailure(
    new Error("FFmpeg execution failed"),
    context,
    "fallback",
  );
  assert.match(error.message, /无法读取这个视频/);
  assert.match(error.details, /INVALID_INPUT/);
  assert.doesNotMatch(error.details, /\/input\//);
});

test("AV1 decoder not-implemented failures are identified without treating MP4 track IDs as dimensions", () => {
  const context = {
    stage: "encode",
    bytes: 122494321,
    exitCode: 1,
    reasons: [],
  };
  captureTranscodeLog(
    context,
    "  Stream #0:0[0x1](und): Video: av1 (Main), yuv420p, 1920x1080",
  );
  captureTranscodeLog(
    context,
    "  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz",
  );
  captureTranscodeLog(
    context,
    "Error while opening decoder for input stream #0:0 : Not yet implemented in FFmpeg, patches welcome",
  );
  const error = transcodeFailure(
    new Error("FFmpeg execution failed"),
    context,
    "fallback",
  );
  assert.equal(error.code, "UNSUPPORTED_CODEC");
  assert.equal(error.inputCodec, "av1");
  assert.match(error.inputAudio, /aac/);
  assert.match(error.details, /1920×1080/);
  assert.doesNotMatch(error.details, /视频: av1 \/ 0×1(?:\s|$)/);
});
