import { createWriteStream } from "node:fs";
import { chmod, mkdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const filename = process.platform === "win32" ? "yt-dlp.exe" : process.platform === "darwin" ? "yt-dlp_macos" : "yt-dlp";
const target = join(projectRoot, "bin", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
const temporary = `${target}.download`;
const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${filename}`;

await mkdir(dirname(target), { recursive: true });
await rm(temporary, { force: true });
console.log(`正在下载 ${url}`);
const response = await fetch(url, { redirect: "follow", headers: { "User-Agent": "Bright-Video-Engine-Setup/1.0" } });
if (!response.ok || !response.body) throw new Error(`yt-dlp 下载失败：HTTP ${response.status}`);
await pipeline(response.body, createWriteStream(temporary));
await rename(temporary, target);
if (process.platform !== "win32") await chmod(target, 0o755);
console.log(`yt-dlp 已安装到 ${target}`);
console.log("FFmpeg 由 ffmpeg-static npm 依赖提供。运行 npm run doctor 检查引擎状态。");
