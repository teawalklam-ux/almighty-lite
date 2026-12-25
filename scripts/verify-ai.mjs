import { chromium } from "playwright";
import { PNG } from "pngjs";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const baseURL = process.env.TEST_BASE_URL || "http://127.0.0.1:4180";
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : "chromium",
});
await mkdir("artifacts", { recursive: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  await page.goto(`${baseURL}/tools/image/ocr`);
  const textImage = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1000;
    canvas.height = 280;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 1000, 280);
    ctx.fillStyle = "black";
    ctx.font = '56px "Microsoft YaHei", sans-serif';
    ctx.fillText("拾光工作台", 40, 95);
    ctx.font = "52px Arial";
    ctx.fillText("HELLO NAS 2026", 40, 205);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "ocr-fixture.png",
      mimeType: "image/png",
      buffer: Buffer.from(textImage, "base64"),
    });
  await page.getByRole("button", { name: "开始识别" }).click();
  await page.waitForFunction(
    () =>
      document
        .querySelector(".result-panel textarea")
        ?.value?.includes("HELLO"),
    undefined,
    { timeout: 180_000 },
  );
  const text = await page.locator(".result-panel textarea").inputValue();
  assert.match(text, /HELLO NAS 2026/);
  assert.match(text.replace(/\s/g, ""), /拾光工作台/);
  console.log("OCR 简体中文与英文真实识别通过。");
  await page.screenshot({ path: "artifacts/ocr-verified.png", fullPage: true });
  await page.goto(`${baseURL}/tools/image/remove-background`);
  const image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 600;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#e6eff5";
    ctx.fillRect(0, 0, 600, 600);
    ctx.fillStyle = "#ef5c15";
    ctx.beginPath();
    ctx.ellipse(300, 335, 155, 165, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#317b35";
    ctx.beginPath();
    ctx.ellipse(360, 166, 73, 26, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#684018";
    ctx.fillRect(296, 151, 12, 48);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "fruit-fixture.png",
      mimeType: "image/png",
      buffer: Buffer.from(image, "base64"),
    });
  await page.getByRole("button", { name: "开始去背景" }).click();
  let last = "";
  const timer = setInterval(async () => {
    const phase = await page
      .locator(".progress-block")
      .innerText()
      .catch(() => "");
    if (phase && phase !== last) {
      last = phase;
      console.log(phase.replace(/\n/g, " "));
    }
  }, 10_000);
  try {
    await page
      .getByRole("button", { name: "下载结果", exact: true })
      .waitFor({ state: "visible" });
    await page.waitForFunction(
      () => !document.querySelector(".image-output button")?.disabled,
      undefined,
      { timeout: 600_000 },
    );
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: "下载结果", exact: true }).click();
    const output = await pending;
    await output.saveAs("artifacts/background-verified.png");
    const result = PNG.sync.read(await readFile(await output.path()));
    const alpha = [];
    for (let i = 3; i < result.data.length; i += 4) alpha.push(result.data[i]);
    assert.equal(result.width, 600);
    assert.equal(result.height, 600);
    assert.ok(
      alpha.some((v) => v < 10),
      "Expected transparent background",
    );
    assert.ok(
      alpha.some((v) => v > 240),
      "Expected visible foreground",
    );
    console.log(
      "BiRefNet 实际推理、透明 PNG 与前景保留通过（合成图测试，不代表所有照片质量）。",
    );
  } finally {
    clearInterval(timer);
  }
} finally {
  await browser.close();
}
