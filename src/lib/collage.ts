import { PDFDocument } from "pdf-lib";
import { canvasToBlob, imageFromFile } from "./files.ts";
import { isPdfFile, renderPdfFirstPage } from "./pdf-page.ts";

export const A4_WIDTH = 2480;
export const A4_HEIGHT = 3508;
export const A4_PT_WIDTH = 595.28;
export const A4_PT_HEIGHT = 841.89;

export const TWO_UP = {
  marginX: 115,
  marginY: 110,
  gap: 90,
} as const;

export const GRID_3X3 = {
  margin: 50,
  gap: 14,
  columns: 3,
  rows: 3,
  border: "#141414",
  borderWidth: 2,
  verticalBias: -0.08,
} as const;

export type PixelBuffer = {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
};

export type CropBox = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

export function twoUpSlot(pageWidth = A4_WIDTH, pageHeight = A4_HEIGHT) {
  const slotH = Math.floor(
    (pageHeight - TWO_UP.marginY * 2 - TWO_UP.gap) / 2,
  );
  return {
    slotH,
    maxW: pageWidth - TWO_UP.marginX * 2,
  };
}

export function gridCellSize(pageWidth = A4_WIDTH, pageHeight = A4_HEIGHT) {
  const { margin, gap, columns, rows } = GRID_3X3;
  return {
    cellW: Math.floor((pageWidth - margin * 2 - gap * (columns - 1)) / columns),
    cellH: Math.floor((pageHeight - margin * 2 - gap * (rows - 1)) / rows),
  };
}

export function containSize(srcW: number, srcH: number, maxW: number, maxH: number) {
  const scale = Math.min(maxW / srcW, maxH / srcH);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

export function coverSourceRect(
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  verticalBias = GRID_3X3.verticalBias,
) {
  const scale = Math.max(targetW / srcW, targetH / srcH);
  const scaledW = srcW * scale;
  const scaledH = srcH * scale;
  const excessX = scaledW - targetW;
  const excessY = scaledH - targetH;
  const left = Math.max(0, excessX / 2);
  const top = Math.max(0, Math.min(excessY, excessY * (0.5 + verticalBias)));
  return {
    sx: left / scale,
    sy: top / scale,
    sw: targetW / scale,
    sh: targetH / scale,
  };
}

export function whiteMarginBox(
  image: PixelBuffer,
  pad = 12,
  threshold = 10,
): CropBox {
  const { data, width, height } = image;
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const alpha = data[index + 3] ?? 255;
      if (alpha === 0) continue;
      const red = data[index] ?? 0;
      const green = data[index + 1] ?? 0;
      const blue = data[index + 2] ?? 0;
      if (
        Math.abs(red - 255) > threshold ||
        Math.abs(green - 255) > threshold ||
        Math.abs(blue - 255) > threshold
      ) {
        if (x < left) left = x;
        if (y < top) top = y;
        if (x + 1 > right) right = x + 1;
        if (y + 1 > bottom) bottom = y + 1;
      }
    }
  }
  if (right <= left || bottom <= top) {
    return { sx: 0, sy: 0, sw: width, sh: height };
  }
  const sx = Math.max(0, left - pad);
  const sy = Math.max(0, top - pad);
  const ex = Math.min(width, right + pad);
  const ey = Math.min(height, bottom + pad);
  return { sx, sy, sw: Math.max(1, ex - sx), sh: Math.max(1, ey - sy) };
}

export function pageCount(itemCount: number, perPage: number) {
  if (itemCount < 1 || perPage < 1) return 0;
  return Math.ceil(itemCount / perPage);
}

function require2d(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法创建拼版画布。");
  return context;
}

function makePage() {
  const canvas = document.createElement("canvas");
  canvas.width = A4_WIDTH;
  canvas.height = A4_HEIGHT;
  const context = require2d(canvas);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, A4_WIDTH, A4_HEIGHT);
  return { canvas, context };
}

export function cropCanvas(
  source: CanvasImageSource,
  box: CropBox,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(box.sw));
  canvas.height = Math.max(1, Math.round(box.sh));
  const context = require2d(canvas);
  context.drawImage(
    source,
    box.sx,
    box.sy,
    box.sw,
    box.sh,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas;
}

export function cropWhiteCanvas(source: HTMLCanvasElement, pad = 12) {
  const context = require2d(source);
  const image = context.getImageData(0, 0, source.width, source.height);
  const box = whiteMarginBox(
    { data: image.data, width: source.width, height: source.height },
    pad,
  );
  if (box.sx === 0 && box.sy === 0 && box.sw === source.width && box.sh === source.height) {
    return source;
  }
  return cropCanvas(source, box);
}

export function paintTwoUpPage(
  sources: CanvasImageSource[],
  pageIndex: number,
) {
  const { canvas, context } = makePage();
  const { slotH, maxW } = twoUpSlot();
  const pair = sources.slice(pageIndex * 2, pageIndex * 2 + 2);
  pair.forEach((source, slotIndex) => {
    const srcW = Math.max(1, sourceWidth(source));
    const srcH = Math.max(1, sourceHeight(source));
    const fitted = containSize(srcW, srcH, maxW, slotH);
    const x = Math.round((A4_WIDTH - fitted.width) / 2);
    const slotY = TWO_UP.marginY + slotIndex * (slotH + TWO_UP.gap);
    const y = slotY + Math.round((slotH - fitted.height) / 2);
    context.drawImage(source, x, y, fitted.width, fitted.height);
  });
  return canvas;
}

export function paintGrid3x3Page(
  sources: CanvasImageSource[],
  pageIndex: number,
) {
  const { canvas, context } = makePage();
  const { cellW, cellH } = gridCellSize();
  const chunk = sources.slice(pageIndex * 9, pageIndex * 9 + 9);
  context.strokeStyle = GRID_3X3.border;
  context.lineWidth = GRID_3X3.borderWidth;
  for (let cellIndex = 0; cellIndex < 9; cellIndex += 1) {
    const row = Math.floor(cellIndex / GRID_3X3.columns);
    const column = cellIndex % GRID_3X3.columns;
    const x = GRID_3X3.margin + column * (cellW + GRID_3X3.gap);
    const y = GRID_3X3.margin + row * (cellH + GRID_3X3.gap);
    const source = chunk[cellIndex];
    if (source) {
      const srcW = Math.max(1, sourceWidth(source));
      const srcH = Math.max(1, sourceHeight(source));
      const crop = coverSourceRect(srcW, srcH, cellW, cellH);
      context.drawImage(
        source,
        crop.sx,
        crop.sy,
        crop.sw,
        crop.sh,
        x,
        y,
        cellW,
        cellH,
      );
    }
    context.strokeRect(x, y, cellW, cellH);
  }
  return canvas;
}

export function composeTwoUpPages(sources: CanvasImageSource[]) {
  const count = pageCount(sources.length, 2);
  return Array.from({ length: count }, (_, index) =>
    paintTwoUpPage(sources, index),
  );
}

export function composeGrid3x3Pages(sources: CanvasImageSource[]) {
  const count = pageCount(sources.length, 9);
  return Array.from({ length: count }, (_, index) =>
    paintGrid3x3Page(sources, index),
  );
}

export function isCollageSource(file: File) {
  if (isPdfFile(file)) return true;
  if (/^image\/(png|jpeg|webp)$/.test(file.type)) return true;
  return /\.(png|jpe?g|webp|pdf)$/i.test(file.name);
}

export async function canvasFromFile(file: File) {
  if (!isCollageSource(file)) {
    throw new Error(
      `不支持的文件：${file.name}。请使用 PNG、JPEG、WebP 或 PDF。`,
    );
  }
  if (isPdfFile(file)) return renderPdfFirstPage(file, 2.4);
  const image = await imageFromFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, image.naturalWidth);
  canvas.height = Math.max(1, image.naturalHeight);
  const context = require2d(canvas);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  return canvas;
}

export async function canvasesToPdf(pages: HTMLCanvasElement[]) {
  if (!pages.length) throw new Error("没有可导出的拼版页面。");
  const target = await PDFDocument.create();
  for (const canvas of pages) {
    const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
    const image = await target.embedJpg(
      new Uint8Array(await blob.arrayBuffer()),
    );
    const page = target.addPage([A4_PT_WIDTH, A4_PT_HEIGHT]);
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: A4_PT_WIDTH,
      height: A4_PT_HEIGHT,
    });
  }
  return new Blob(
    [(await target.save({ useObjectStreams: true })) as BlobPart],
    { type: "application/pdf" },
  );
}

function sourceWidth(source: CanvasImageSource) {
  if ("naturalWidth" in source && source.naturalWidth) return source.naturalWidth;
  if ("width" in source) return Number(source.width) || 0;
  return 0;
}

function sourceHeight(source: CanvasImageSource) {
  if ("naturalHeight" in source && source.naturalHeight)
    return source.naturalHeight;
  if ("height" in source) return Number(source.height) || 0;
  return 0;
}
