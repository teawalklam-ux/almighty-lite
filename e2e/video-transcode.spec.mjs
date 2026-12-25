import { test, expect } from "@playwright/test";
import {
  readFile,
  mkdir,
  mkdtemp,
  copyFile,
  open,
  rm,
  stat,
} from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const fixture = fileURLToPath(
  new URL("./fixtures/transcode-input.mp4", import.meta.url),
);
const oddFixture = fileURLToPath(
  new URL("./fixtures/transcode-odd.mp4", import.meta.url),
);

async function transcode(
  page,
  inspectAudio = false,
  expectCompatibility = false,
) {
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "开始转码", exact: true }).click();
  if (expectCompatibility)
    await expect(page.getByText(/AV1 兼容转码：/)).toBeVisible();
  const output = await downloaded;
  await expect(page.getByRole("status")).toContainText("已生成");
  const bytes = await readFile(await output.path());
  expect(bytes.length).toBeGreaterThan(500);
  expect(bytes.includes(Buffer.from("avc1"))).toBe(true);
  return page.evaluate(
    async ({ bytes, inspectAudio }) => {
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: "video/mp4" }),
      );
      const video = document.createElement("video");
      video.muted = true;
      try {
        await new Promise((resolve, reject) => {
          video.onloadeddata = resolve;
          video.onerror = () =>
            reject(new Error("Output video cannot be decoded"));
          video.src = url;
        });
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext("2d").drawImage(video, 0, 0);
        let sound;
        if (inspectAudio) {
          const audio = await new OfflineAudioContext(
            1,
            48000,
            48000,
          ).decodeAudioData(new Uint8Array(bytes).buffer);
          const samples = audio.getChannelData(0);
          let energy = 0;
          for (const value of samples) energy += value * value;
          sound = {
            duration: audio.duration,
            rms: Math.sqrt(energy / samples.length),
          };
        }
        return {
          width: video.videoWidth,
          height: video.videoHeight,
          duration: video.duration,
          audio: sound,
        };
      } finally {
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
      }
    },
    { bytes: Array.from(bytes), inspectAudio },
  );
}

test("real browser FFmpeg produces playable H.264, preserves small dimensions and handles odd video without audio", async ({
  page,
}) => {
  const uploads = [];
  page.on("request", (request) => {
    if (["POST", "PUT"].includes(request.method())) uploads.push(request.url());
  });
  await page.goto("/tools/video/h264");
  await expect(
    page.getByRole("heading", { name: "H.264 转码", exact: true }),
  ).toBeVisible();
  await page.locator("input[type=file]").setInputFiles(fixture);
  await page.getByRole("combobox", { name: "分辨率" }).click();
  await page.getByRole("option", { name: "不超过 1080p", exact: true }).click();
  const capped = await transcode(page);
  expect([capped.width, capped.height]).toEqual([96, 54]);
  expect(capped.duration).toBeGreaterThan(0);
  await page.getByRole("combobox", { name: "分辨率" }).click();
  await page.getByRole("option", { name: "原尺寸", exact: true }).click();
  await page.locator("input[type=file]").setInputFiles(oddFixture);
  const odd = await transcode(page);
  expect([odd.width, odd.height]).toEqual([64, 62]);
  await page.goto("/tools/video/transcode");
  await page.locator("input[type=file]").setInputFiles(fixture);
  const quality = await transcode(page);
  expect([quality.width, quality.height]).toEqual([96, 54]);
  expect(uploads).toEqual([]);
});

test("failed core load and corrupt input show useful errors and allow retry", async ({
  page,
}) => {
  await page.route("**/vendor/ffmpeg/esm/ffmpeg-core.js", (route) =>
    route.fulfill({ status: 404, body: "not found" }),
  );
  await page.goto("/tools/video/h264");
  await page.locator("input[type=file]").setInputFiles(fixture);
  await page.getByRole("button", { name: "开始转码", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("转码组件加载失败");
  await page.unroute("**/vendor/ffmpeg/esm/ffmpeg-core.js");
  await transcode(page);
  await page.locator("input[type=file]").setInputFiles({
    name: "broken.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.from("not a video"),
  });
  await page.getByRole("button", { name: "开始转码", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("无法读取这个视频");
  await page.locator("input[type=file]").setInputFiles(fixture);
  await transcode(page);
});

test("cancel while loading releases the worker and another transcode can start", async ({
  page,
}) => {
  let requested;
  let release;
  const loading = new Promise((resolve) => {
    requested = resolve;
  });
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/vendor/ffmpeg/esm/ffmpeg-core.js", async (route) => {
    requested();
    await gate;
    await route.abort().catch(() => {});
  });
  try {
    await page.goto("/tools/video/h264");
    await page.locator("input[type=file]").setInputFiles(fixture);
    await page.getByRole("button", { name: "开始转码", exact: true }).click();
    await loading;
    await page.getByRole("button", { name: "取消", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "开始转码", exact: true }),
    ).toBeEnabled();
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    release();
  }
  await page.unroute("**/vendor/ffmpeg/esm/ffmpeg-core.js");
  await transcode(page);
});

test("116 MiB HEVC 10-bit input is mounted without a whole-file arrayBuffer and produces playable 1080p", async ({
  page,
}) => {
  const root = join(process.cwd(), "artifacts");
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, "large-video-"));
  const path = join(directory, "large-input.mp4");
  const source = fileURLToPath(
    new URL("./fixtures/transcode-hevc10.mp4", import.meta.url),
  );
  try {
    await copyFile(source, path);
    const original = (await stat(path)).size;
    const target = 116 * 1024 * 1024;
    const file = await open(path, "r+");
    try {
      // A legal MP4 free box exercises input size without committing 116 MiB.
      const header = Buffer.alloc(8);
      header.writeUInt32BE(target - original, 0);
      header.write("free", 4);
      await file.write(header, 0, 8, original);
      await file.truncate(target);
    } finally {
      await file.close();
    }
    await page.addInitScript(() => {
      File.prototype.arrayBuffer = async () => {
        throw new Error(
          "Whole-file input copies are forbidden by this regression",
        );
      };
    });
    const uploads = [];
    page.on("request", (request) => {
      if (["POST", "PUT"].includes(request.method()))
        uploads.push(request.url());
    });
    await page.goto("/tools/video/h264");
    await page.locator("input[type=file]").setInputFiles(path);
    await page.getByRole("combobox", { name: "分辨率" }).click();
    await page
      .getByRole("option", { name: "不超过 1080p", exact: true })
      .click();
    const output = await transcode(page);
    expect([output.width, output.height]).toEqual([1920, 1080]);
    expect(output.duration).toBeGreaterThan(0);
    expect(uploads).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("failures expose local diagnostics without input names and clearing the file clears details", async ({
  page,
}) => {
  await page.goto("/tools/video/h264");
  await page.locator("input[type=file]").setInputFiles({
    name: "private-family-name.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.from("not a video"),
  });
  await page.getByRole("button", { name: "开始转码", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("无法读取这个视频");
  await page.getByText("错误详情", { exact: true }).click();
  const details = page.getByRole("textbox", { name: "转码错误详情" });
  await expect(details).toHaveValue(/错误代码: INVALID_INPUT/);
  await expect(details).toHaveValue(/阶段: encode/);
  await expect(details).not.toHaveValue(/private-family-name/);
  await expect(
    page.getByRole("button", { name: "复制错误详情", exact: true }),
  ).toBeVisible();
  await page.locator("input[type=file]").setInputFiles(fixture);
  await expect(details).toHaveCount(0);
  await transcode(page);
});

test("real AV1 input falls back to browser H264 with audible synchronized AAC and no uploads", async ({
  page,
}) => {
  const uploads = [];
  page.on("request", (request) => {
    if (["POST", "PUT"].includes(request.method())) uploads.push(request.url());
  });
  await page.goto("/tools/video/h264");
  await page
    .locator("input[type=file]")
    .setInputFiles(
      fileURLToPath(new URL("./fixtures/transcode-av1.mp4", import.meta.url)),
    );
  await page.getByRole("combobox", { name: "分辨率" }).click();
  await page.getByRole("option", { name: "不超过 1080p", exact: true }).click();
  const output = await transcode(page, true, true);
  expect([output.width, output.height]).toEqual([192, 108]);
  expect(output.duration).toBeGreaterThan(1.2);
  expect(output.duration).toBeLessThan(1.9);
  expect(output.audio.rms).toBeGreaterThan(0.01);
  expect(Math.abs(output.audio.duration - output.duration)).toBeLessThan(0.2);
  expect(uploads).toEqual([]);
});

test("AV1 compatibility recording cancels cleanly and a later transcode succeeds", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__videoUrls = new Set();
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      window.__videoUrls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      window.__videoUrls.delete(url);
      revoke(url);
    };
  });
  await page.goto("/tools/video/h264");
  await page
    .locator("input[type=file]")
    .setInputFiles(
      fileURLToPath(new URL("./fixtures/transcode-av1.mp4", import.meta.url)),
    );
  await page.getByRole("button", { name: "开始转码", exact: true }).click();
  await expect(page.getByText(/AV1 兼容转码：/)).toBeVisible();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "开始转码", exact: true }),
  ).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__videoUrls.size)).toBe(0);
  await page.locator("input[type=file]").setInputFiles(fixture);
  await transcode(page);
});
