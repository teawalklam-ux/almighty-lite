import { createWriteStream, createReadStream, existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { dirname, join } from "node:path";
import { dataRoot } from "../api/engine.mjs";

const models = [
  { file: "birefnet-lite-1024.onnx", url: "https://huggingface.co/CoderViking/birefnet-lite-onnx/resolve/dc06453148f01ef4131f17e9b791345e32e8ee78/birefnet-lite-1024.onnx", sha: "50a57872cc739192446da2a934159f957c81af8b5a161dfda8e3daa51660ca67" },
  { file: "ocr/eng.traineddata.gz", url: "https://tessdata.projectnaptha.com/4.0.0/eng.traineddata.gz" },
  { file: "ocr/chi_sim.traineddata.gz", url: "https://tessdata.projectnaptha.com/4.0.0/chi_sim.traineddata.gz" },
];
async function sha256(path) { const hash = createHash("sha256"); for await (const chunk of createReadStream(path)) hash.update(chunk); return hash.digest("hex"); }
for (const model of models) {
  const target = join(dataRoot, "models", model.file);
  if (existsSync(target) && (!model.sha || await sha256(target) === model.sha)) { console.log(`已准备 ${model.file}`); continue; }
  await mkdir(dirname(target), { recursive: true });
  const temporary = `${target}.download`;
  try {
    console.log(`下载模型 ${model.file}`);
    const response = await fetch(model.url, { signal: AbortSignal.timeout(10 * 60_000) });
    if (!response.ok || !response.body) throw new Error(`下载失败：HTTP ${response.status}`);
    await pipeline(response.body, createWriteStream(temporary));
    if (model.sha && await sha256(temporary) !== model.sha) throw new Error("模型 SHA-256 不匹配，拒绝安装。");
    await rename(temporary, target);
    console.log(`已准备 ${model.file}`);
  } finally { await rm(temporary, { force: true }); }
}
console.log("模型已保存在数据目录，浏览器将优先从当前实例读取。模型不上传 GitHub。");
