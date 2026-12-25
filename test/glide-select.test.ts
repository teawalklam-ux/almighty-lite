import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { readSelectOptions } from "../src/lib/select-options.ts";

test("reads option values and Chinese labels from select children", () => {
  const children = [
    createElement("option", { value: "pages" }, "逐页拆分"),
    createElement("option", { value: "ranges", disabled: true }, "按页码范围"),
  ];
  assert.deepEqual(readSelectOptions(children), [
    { value: "pages", label: "逐页拆分", disabled: false },
    { value: "ranges", label: "按页码范围", disabled: true },
  ]);
});

test("tool sources no longer use native select elements", () => {
  const files = [
    "src/tools/PdfTools.tsx",
    "src/tools/ImageTools.tsx",
    "src/tools/TextTools.tsx",
    "src/tools/MediaTools.tsx",
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /GlideSelect/, file);
    assert.equal(/<select[\s>]/.test(source), false, file);
  }
});
