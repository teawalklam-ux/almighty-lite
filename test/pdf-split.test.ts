import test from "node:test";
import assert from "node:assert/strict";
import {
  parsePageRanges,
  rangeFileStem,
  rangeIndices,
} from "../src/lib/pdf-split.ts";

test("parses comma-separated page ranges including Chinese punctuation", () => {
  assert.deepEqual(parsePageRanges("1-3,5，8-10", 12), [
    { start: 1, end: 3 },
    { start: 5, end: 5 },
    { start: 8, end: 10 },
  ]);
  assert.deepEqual(parsePageRanges(" 2 到 4 、 6 ", 6), [
    { start: 2, end: 4 },
    { start: 6, end: 6 },
  ]);
  assert.deepEqual(rangeIndices({ start: 1, end: 3 }), [0, 1, 2]);
  assert.equal(rangeFileStem({ start: 5, end: 5 }), "pages-005");
  assert.equal(rangeFileStem({ start: 1, end: 3 }), "pages-001-003");
});

test("rejects empty, inverted and out-of-range page ranges", () => {
  assert.throws(() => parsePageRanges("  ", 3), /请填写页码范围/);
  assert.throws(() => parsePageRanges("1-3-5", 8), /格式无效/);
  assert.throws(() => parsePageRanges("3-1", 8), /起始页不能大于结束页/);
  assert.throws(() => parsePageRanges("1-4", 3), /1 到 3/);
  assert.throws(() => parsePageRanges("0,2", 3), /格式无效/);
});
