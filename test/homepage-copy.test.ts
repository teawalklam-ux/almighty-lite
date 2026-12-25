import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("homepage headline keeps the line break and drops punctuation", async () => {
  const source = await readFile(
    new URL("../src/components/Dashboard.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    source,
    /把日常工具\s*<br \/>\s*<span>收进一处<\/span>/,
  );
  assert.equal(source.includes("把日常工具，"), false);
  assert.equal(source.includes("收进一处。"), false);
});

test("homepage no longer shows the two explanatory asides", async () => {
  const source = await readFile(
    new URL("../src/components/Dashboard.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(source.includes("无需上传到第三方服务"), false);
  assert.equal(source.includes("收藏与最近使用保存在当前浏览器"), false);
});

test("theme toggle stacks sun and moon icons for hover swap", async () => {
  const source = await readFile(
    new URL("../src/App.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(source.includes("theme-button-current"), true);
  assert.equal(source.includes("theme-button-next"), true);
  assert.match(source, /theme === "dark" \? <Sun size=\{18\} \/> : <Moon size=\{18\} \/>/);
  assert.match(source, /theme === "dark" \? <Moon size=\{18\} \/> : <Sun size=\{18\} \/>/);
});
