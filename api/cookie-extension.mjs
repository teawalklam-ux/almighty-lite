import { ZipArchive } from "archiver";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { projectRoot } from "./engine.mjs";

const FILES = [
  "manifest.json",
  "popup.html",
  "popup.js",
  "sync-core.mjs",
  "sniff-core.mjs",
  "background.js",
];

export async function buildCookieExtensionZip() {
  const root = join(projectRoot, "browser-extension", "chrome");
  for (const name of FILES) {
    const info = await stat(join(root, name));
    if (!info.isFile() || info.size > 256 * 1024)
      throw new Error("扩展文件异常。");
  }
  const archive = new ZipArchive({ zlib: { level: 9 } });
  const sink = new PassThrough();
  const chunks = [];
  const finished = new Promise((resolve, reject) => {
    sink.on("data", (chunk) => chunks.push(chunk));
    sink.on("finish", resolve);
    sink.on("error", reject);
    archive.on("error", reject);
  });
  archive.pipe(sink);
  for (const name of FILES) archive.file(join(root, name), { name });
  await archive.finalize();
  await finished;
  return Buffer.concat(chunks);
}
