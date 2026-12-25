import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { dataRoot } from "./engine.mjs";
const files = new Set([
  "birefnet-lite-1024.onnx",
  "ocr/eng.traineddata.gz",
  "ocr/chi_sim.traineddata.gz",
]);
export async function serveModel(req, res) {
  const pathname = new URL(req.url || "/", "http://localhost").pathname;
  if (!pathname.startsWith("/models/")) return false;
  const file = pathname.slice(8);
  if (!["GET", "HEAD"].includes(req.method) || !files.has(file)) {
    res.writeHead(404);
    res.end();
    return true;
  }
  const path = join(dataRoot, "models", file);
  try {
    const info = await stat(path);
    if (!info.isFile()) throw new Error();
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": info.size,
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method === "HEAD") res.end();
    else await pipeline(createReadStream(path), res);
  } catch {
    if (!res.headersSent) {
      res.writeHead(404);
      res.end();
    } else res.destroy();
  }
  return true;
}
