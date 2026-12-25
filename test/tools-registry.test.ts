import test from "node:test";
import assert from "node:assert/strict";
import { findToolByPath, toolPath, tools } from "../src/lib/tools.ts";

test("batch tools are registered with unique routes", () => {
  const ids = [
    "image-collage",
    "pdf-invoice",
    "text-stats",
    "url-untrack",
    "file-hash",
  ];
  for (const id of ids) {
    const tool = tools.find((item) => item.id === id);
    assert.ok(tool, `missing ${id}`);
    assert.equal(tool.local, true);
    assert.equal(findToolByPath(toolPath(tool))?.id, id);
  }
  const paths = tools.map(toolPath);
  assert.equal(new Set(paths).size, paths.length);
  assert.equal(new Set(tools.map((tool) => tool.id)).size, tools.length);
  assert.equal(tools.length, 27);
  const h264 = tools.find((item) => item.id === "video-h264");
  assert.ok(h264);
  assert.equal(h264.local, true);
  assert.equal(toolPath(h264), "/tools/video/h264");
});
