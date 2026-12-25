import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { handleApi } from "./api/http.mjs";
import { serveModel } from "./api/models.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const dist = join(root, "dist");
const port = Number(process.env.PORT || 4174);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

createServer(async (req, res) => {
  try {
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "DENY");
    if (await handleApi(req, res)) return;
    if (await serveModel(req, res)) return;

    if (!existsSync(dist)) {
      res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({ error: "尚未构建前端，请先运行 npm run build。" }),
      );
      return;
    }
    const pathname = decodeURIComponent(
      new URL(req.url || "/", `http://${req.headers.host || "localhost"}`)
        .pathname,
    );
    const candidate = resolve(dist, `.${pathname}`);
    const found =
      candidate.startsWith(`${resolve(dist)}${sep}`) &&
      existsSync(candidate) &&
      statSync(candidate).isFile();
    if (!found && extname(pathname)) {
      res.writeHead(404);
      res.end("文件不存在");
      return;
    }
    const file = found ? candidate : join(dist, "index.html");
    res.writeHead(200, {
      "Content-Type": mime[extname(file)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control":
        extname(file) === ".html" ? "no-cache" : "public, max-age=3600",
    });
    const stream = createReadStream(file);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  } catch {
    if (!res.headersSent) {
      res.writeHead(400);
      res.end("无效请求");
    } else res.destroy();
  }
}).listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log(`拾光工作台已启动：http://localhost:${port}`),
);
