import test from "node:test";
import assert from "node:assert/strict";
import {
  A4_HEIGHT,
  A4_PT_HEIGHT,
  A4_PT_WIDTH,
  A4_WIDTH,
  containSize,
  coverSourceRect,
  gridCellSize,
  isCollageSource,
  pageCount,
  twoUpSlot,
  whiteMarginBox,
} from "../src/lib/collage.ts";

test("A4 two-up and 3x3 layout match the reimbursement sheet sizes", () => {
  assert.equal(A4_WIDTH, 2480);
  assert.equal(A4_HEIGHT, 3508);
  const two = twoUpSlot();
  assert.equal(two.maxW, 2480 - 115 * 2);
  assert.equal(two.slotH, Math.floor((3508 - 110 * 2 - 90) / 2));
  const grid = gridCellSize();
  assert.equal(grid.cellW, Math.floor((2480 - 50 * 2 - 14 * 2) / 3));
  assert.equal(grid.cellH, Math.floor((3508 - 50 * 2 - 14 * 2) / 3));
  assert.equal(pageCount(2, 2), 1);
  assert.equal(pageCount(3, 2), 2);
  assert.equal(pageCount(9, 9), 1);
  assert.equal(pageCount(10, 9), 2);
});

test("white-margin crop finds the ink box and pads it", () => {
  const width = 10;
  const height = 8;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  function paint(x: number, y: number) {
    const index = (y * width + x) * 4;
    data[index] = 10;
    data[index + 1] = 10;
    data[index + 2] = 10;
  }
  paint(3, 2);
  paint(6, 5);
  const box = whiteMarginBox({ data, width, height }, 1, 10);
  assert.deepEqual(box, { sx: 2, sy: 1, sw: 6, sh: 6 });
});

test("A4 point size matches ISO 216 for printable PDF pages", () => {
  assert.equal(Math.round(A4_PT_WIDTH), 595);
  assert.equal(Math.round(A4_PT_HEIGHT), 842);
  assert.equal(
    isCollageSource(new File([], "ticket.PDF", { type: "" })),
    true,
  );
  assert.equal(
    isCollageSource(new File([], "shot.webp", { type: "image/webp" })),
    true,
  );
  assert.equal(
    isCollageSource(new File([], "notes.gif", { type: "image/gif" })),
    false,
  );
});

test("contain and cover keep the target cell filled without leaving the source", () => {
  const fitted = containSize(400, 200, 200, 200);
  assert.deepEqual(fitted, { width: 200, height: 100 });
  const cover = coverSourceRect(400, 200, 100, 100, -0.08);
  assert.ok(cover.sw <= 400 + 1e-6);
  assert.ok(cover.sh <= 200 + 1e-6);
  assert.ok(cover.sx >= 0);
  assert.ok(cover.sy >= 0);
});
