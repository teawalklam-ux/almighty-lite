import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { mkdtemp, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  h264ScaleFilter,
  h264TranscodeArgs,
  transcodeArgs,
} from "../src/lib/video-transcode.ts";

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
const packaged = require("ffmpeg-static");
const ffmpeg = packaged && existsSync(packaged) ? packaged : "ffmpeg";

async function ffmpegAvailable() {
  try {
    await exec(ffmpeg, ["-version"], { windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

async function inspect(path) {
  try {
    await exec(ffmpeg, ["-i", path], { windowsHide: true });
    return "";
  } catch (error) {
    return `${error.stdout || ""}\n${error.stderr || ""}`;
  }
}

test("quality transcode keeps resolution and does not scale", async (t) => {
  const quality = transcodeArgs("quality").join(" ");
  assert.match(quality, /-crf 18/);
  assert.doesNotMatch(quality, /scale/);
  if (!(await ffmpegAvailable())) {
    t.skip("本机没有可执行的 FFmpeg，只检查参数");
    return;
  }
  const directory = await mkdtemp(join(tmpdir(), "allmighty-video-"));
  try {
    await exec(
      ffmpeg,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=64x64:rate=10",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=44100",
        "-t",
        "0.3",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "input.mp4",
      ],
      { cwd: directory, windowsHide: true },
    );
    await exec(ffmpeg, ["-y", ...transcodeArgs("quality")], {
      cwd: directory,
      windowsHide: true,
    });
    const output = join(directory, "output.mp4");
    assert.ok((await stat(output)).size > 1000);
    const info = await inspect(output);
    assert.match(info, /h264/i);
    assert.match(info, /64x64/);
    await exec(ffmpeg, ["-y", ...transcodeArgs("copy")], {
      cwd: directory,
      windowsHide: true,
    });
    const copied = await inspect(join(directory, "output.mp4"));
    assert.match(copied, /h264/i);
    assert.match(copied, /64x64/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("h264 transcode chooses crf, stays even, and only scales down", async (t) => {
  const standard = h264TranscodeArgs("standard", "original").join(" ");
  assert.match(standard, /libx264/);
  assert.match(standard, /-crf 23/);
  assert.match(standard, /yuv420p/);
  assert.match(standard, /-c:a aac/);
  assert.ok(standard.includes(h264ScaleFilter("original")));
  assert.match(h264TranscodeArgs("high", "1080").join(" "), /-crf 20/);
  assert.match(h264TranscodeArgs("high", "1080").join(" "), /min\(iw,1920\)/);
  assert.match(h264TranscodeArgs("small", "720").join(" "), /-crf 28/);
  assert.match(h264TranscodeArgs("small", "720").join(" "), /min\(ih,720\)/);
  assert.match(h264ScaleFilter("720"), /force_original_aspect_ratio=decrease/);
  if (!(await ffmpegAvailable())) {
    t.skip("本机没有可执行的 FFmpeg，只检查参数");
    return;
  }

  const directory = await mkdtemp(join(tmpdir(), "allmighty-h264-"));
  try {
    await exec(
      ffmpeg,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=64x64:rate=10",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=44100",
        "-t",
        "0.3",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "input.mp4",
      ],
      { cwd: directory, windowsHide: true },
    );
    await exec(ffmpeg, ["-y", ...h264TranscodeArgs("standard", "original")], {
      cwd: directory,
      windowsHide: true,
    });
    const kept = await inspect(join(directory, "output.mp4"));
    assert.match(kept, /h264/i);
    assert.match(kept, /aac/i);
    assert.match(kept, /64x64/);

    await exec(
      ffmpeg,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=96x54:rate=8",
        "-t",
        "0.2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-an",
        "input.mp4",
      ],
      { cwd: directory, windowsHide: true },
    );
    await exec(ffmpeg, ["-y", ...h264TranscodeArgs("small", "1080")], {
      cwd: directory,
      windowsHide: true,
    });
    const capped = await inspect(join(directory, "output.mp4"));
    assert.match(capped, /h264/i);
    assert.match(capped, /96x54/);

    await exec(
      ffmpeg,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=65x63:rate=8",
        "-t",
        "0.2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv444p",
        "-an",
        "input.mp4",
      ],
      { cwd: directory, windowsHide: true },
    );
    await exec(ffmpeg, ["-y", ...h264TranscodeArgs("standard", "original")], {
      cwd: directory,
      windowsHide: true,
    });
    const even = await inspect(join(directory, "output.mp4"));
    assert.match(even, /64x62/);

    await exec(
      ffmpeg,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=1440x810:rate=5",
        "-frames:v",
        "2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-pix_fmt",
        "yuv420p",
        "-an",
        "input.mp4",
      ],
      { cwd: directory, windowsHide: true },
    );
    await exec(ffmpeg, ["-y", ...h264TranscodeArgs("small", "720")], {
      cwd: directory,
      windowsHide: true,
    });
    const shrunk = await inspect(join(directory, "output.mp4"));
    assert.match(shrunk, /h264/i);
    assert.match(shrunk, /1280x720/);
    assert.ok((await stat(join(directory, "output.mp4"))).size > 500);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
