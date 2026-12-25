import { mkdir, copyFile, cp, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const target = join(root, "public", "vendor", "tesseract");
await mkdir(join(target, "core"), { recursive: true });
await copyFile(
  join(root, "node_modules/tesseract.js/dist/worker.min.js"),
  join(target, "worker.min.js"),
);
for (const name of await readdir(
  join(root, "node_modules/tesseract.js-core"),
)) {
  if (/^tesseract-core.*\.wasm(?:\.js)?$/.test(name))
    await copyFile(
      join(root, "node_modules/tesseract.js-core", name),
      join(target, "core", name),
    );
}
const pdfjsVendor = join(root, "public", "vendor", "pdfjs");
await cp(
  join(root, "node_modules/pdfjs-dist/cmaps"),
  join(pdfjsVendor, "cmaps"),
  {
    recursive: true,
  },
);
await cp(
  join(root, "node_modules/pdfjs-dist/standard_fonts"),
  join(pdfjsVendor, "standard_fonts"),
  { recursive: true },
);
console.log("OCR Worker 与 WASM 已准备为同源静态资源。");
console.log("PDF CMap 与标准字体已准备为同源静态资源。");
const ffmpegVendor = join(root, "public", "vendor", "ffmpeg", "esm");
await mkdir(ffmpegVendor, { recursive: true });
// Vite bundles FFmpeg's module worker, which imports the ESM core's default export.
const ffmpegCore = join(root, "node_modules/@ffmpeg/core/dist/esm");
await copyFile(
  join(ffmpegCore, "ffmpeg-core.js"),
  join(ffmpegVendor, "ffmpeg-core.js"),
);
await copyFile(
  join(ffmpegCore, "ffmpeg-core.wasm"),
  join(ffmpegVendor, "ffmpeg-core.wasm"),
);
console.log("FFmpeg WASM 已准备为同源静态资源。");
