import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import wasmModuleUrl from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";

// Pinned MIT-licensed browser export; see THIRD_PARTY_NOTICES.md.
let modelUrl =
  import.meta.env.VITE_BACKGROUND_MODEL_URL ||
  "https://huggingface.co/CoderViking/birefnet-lite-onnx/resolve/dc06453148f01ef4131f17e9b791345e32e8ee78/birefnet-lite-1024.onnx";
const side = 1024;
const progress = (value: number, phase: string) =>
  self.postMessage({ type: "progress", value, phase });

async function loadModel() {
  if (!import.meta.env.VITE_BACKGROUND_MODEL_URL) {
    const local = new URL("/models/birefnet-lite-1024.onnx", self.location.origin).href;
    try { if ((await fetch(local, { method: "HEAD" })).ok) modelUrl = local; } catch { /* Optional self-hosted weights. */ }
  }
  let cache: Cache | undefined;
  try {
    if (typeof caches !== "undefined")
      cache = await caches.open("allmighty-model-v1");
  } catch {
    /* HTTP LAN may not expose CacheStorage. */
  }
  const cached = await cache?.match(modelUrl);
  if (cached) return new Uint8Array(await cached.arrayBuffer());
  const response = await fetch(modelUrl, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok || !response.body)
    throw new Error(
      "模型下载失败，请检查到模型站点的网络，或配置本地模型地址。",
    );
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  const total = Number(response.headers.get("content-length"));
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    progress(
      total ? Math.round((loaded / total) * 65) : 10,
      `下载模型 ${(loaded / 1048576).toFixed(0)} MB`,
    );
  }
  const result = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    await cache?.put(modelUrl, new Response(result));
  } catch {
    /* Cache quota is optional. */
  }
  return result;
}

self.onmessage = async ({ data }: MessageEvent<{ file: File }>) => {
  let session: ort.InferenceSession | undefined;
  let bitmap: ImageBitmap | undefined;
  try {
    progress(0, "正在加载模型");
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: wasmModuleUrl };
    session = await ort.InferenceSession.create(await loadModel(), {
      executionProviders: ["wasm"],
    });
    bitmap = await createImageBitmap(data.file);
    if (bitmap.width * bitmap.height > 40_000_000)
      throw new Error("图片超过 4000 万像素，请先缩小图片。");
    const inputCanvas = new OffscreenCanvas(side, side);
    const inputContext = inputCanvas.getContext("2d")!;
    inputContext.drawImage(bitmap, 0, 0, side, side);
    const rgba = inputContext.getImageData(0, 0, side, side).data;
    const plane = side * side;
    const input = new Float32Array(3 * plane);
    const means = [0.485, 0.456, 0.406],
      deviations = [0.229, 0.224, 0.225];
    for (let channel = 0; channel < 3; channel++) {
      for (let index = 0; index < plane; index++)
        input[channel * plane + index] =
          (rgba[index * 4 + channel] / 255 - means[channel]) /
          deviations[channel];
    }
    progress(70, "正在推理，CPU 模式可能需要数分钟");
    const tensor = new ort.Tensor("float32", input, [1, 3, side, side]);
    const result = await session.run({ input_image: tensor });
    const logits = result.output_image.data as Float32Array;
    const matte = inputContext.createImageData(side, side);
    for (let index = 0; index < plane; index++) {
      matte.data[index * 4] =
        matte.data[index * 4 + 1] =
        matte.data[index * 4 + 2] =
          255;
      matte.data[index * 4 + 3] = Math.round(
        255 / (1 + Math.exp(-logits[index])),
      );
    }
    inputContext.putImageData(matte, 0, 0);
    progress(95, "正在合成透明图像");
    const output = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = output.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    context.globalCompositeOperation = "destination-in";
    context.drawImage(inputCanvas, 0, 0, bitmap.width, bitmap.height);
    const blob = await output.convertToBlob({ type: "image/png" });
    tensor.dispose();
    Object.values(result).forEach((value) => value.dispose());
    self.postMessage({ type: "done", blob });
  } catch (error) {
    self.postMessage({
      type: "error",
      message:
        error instanceof Error
          ? error.message
          : "模型执行失败，请检查内存与网络后重试。",
    });
  } finally {
    bitmap?.close();
    await session?.release();
  }
};
