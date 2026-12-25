import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultWatermarkSettings,
  drawWatermark,
  fitPreviewPixels,
  normalizeWatermarkSettings,
  parseWatermarkPreset,
  serializeWatermarkPreset,
} from "../src/lib/watermark.ts";

test("normalizes watermark settings and clamps ranges", () => {
  const next = normalizeWatermarkSettings({
    tiled: false,
    text: "hello",
    color: "red",
    opacity: 9,
    spacing: 99,
    size: 0,
    angle: 180,
    xRatio: 2,
    yRatio: -1,
  });
  assert.equal(next.tiled, false);
  assert.equal(next.text, "hello");
  assert.equal(next.color, defaultWatermarkSettings.color);
  assert.equal(next.opacity, 1);
  assert.equal(next.spacing, 16);
  assert.equal(next.size, 0.1);
  assert.equal(next.angle, 90);
  assert.equal(next.xRatio, 1);
  assert.equal(next.yRatio, 0);
});

test("serializes and parses watermark presets", () => {
  const settings = normalizeWatermarkSettings({
    tiled: false,
    text: "仅供内部核对",
    color: "#112233",
    opacity: 0.4,
    xRatio: 0.2,
    yRatio: 0.8,
  });
  assert.deepEqual(
    parseWatermarkPreset(serializeWatermarkPreset(settings)),
    settings,
  );
  assert.equal(parseWatermarkPreset("{not json"), null);
  assert.equal(parseWatermarkPreset(JSON.stringify({ version: 2 })), null);
});

test("preview pixels keep the source aspect ratio", () => {
  assert.deepEqual(fitPreviewPixels(1600, 800), { width: 800, height: 400 });
  assert.deepEqual(fitPreviewPixels(240, 320, 800), {
    width: 600,
    height: 800,
  });
  assert.deepEqual(fitPreviewPixels(0, -5), { width: 800, height: 800 });
});

test("tiled watermark repeats text across the canvas", () => {
  const calls = [];
  const context = {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    fillText(text, x, y) {
      calls.push({ text, x, y });
    },
    measureText(text) {
      return { width: String(text).length * 8 };
    },
    font: "",
    fillStyle: "",
    globalAlpha: 1,
    textAlign: "start",
    textBaseline: "alphabetic",
  };
  drawWatermark(context, 400, 300, {
    ...defaultWatermarkSettings,
    text: "拾光",
  });
  assert.ok(calls.length > 4);
  assert.ok(calls.every((call) => call.text === "拾光"));
});
