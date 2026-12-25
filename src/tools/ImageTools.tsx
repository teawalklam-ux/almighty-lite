import { useCallback, useEffect, useId, useRef, useState } from "react";
import { copyText } from "../lib/clipboard";
import {
  Download,
  FileImage,
  LayoutGrid,
  LoaderCircle,
  ScanText,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { GlideSelect } from "../components/GlideSelect";
import { ScrubNumberField } from "../components/ScrubNumberField";
import { Field, Status, ToolFrame } from "../components/ToolFrame";
import { WatermarkFields } from "../components/WatermarkFields";
import { WatermarkPreview } from "../components/WatermarkPreview";
import {
  canvasFromFile,
  canvasesToPdf,
  composeGrid3x3Pages,
  composeTwoUpPages,
  cropWhiteCanvas,
  isCollageSource,
  pageCount,
} from "../lib/collage";
import { fileIdentity } from "../lib/file-identity";
import {
  canvasToBlob,
  downloadBlob,
  formatBytes,
  imageFromFile,
  stem,
} from "../lib/files";
import { useObjectUrl } from "../lib/object-url";
import { createLocalOcrWorker } from "../lib/ocr";
import type { ToolDefinition } from "../lib/tools";
import {
  defaultWatermarkSettings,
  drawWatermark,
  normalizeWatermarkSettings,
} from "../lib/watermark";

function ProgressBlock({
  label,
  progress,
}: {
  label: string;
  progress: number;
}) {
  return (
    <div className="progress-block">
      <div>
        <span>{label}</span>
        <strong>{progress}%</strong>
      </div>
      <i>
        <b style={{ width: `${progress}%` }} />
      </i>
    </div>
  );
}

function ImageInput({
  file,
  onChange,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  const [inputError, setInputError] = useState("");
  function selectFile(next: File | null) {
    if (
      next &&
      (!/^image\/(png|jpeg|webp)$/.test(next.type) ||
        next.size > 50 * 1024 * 1024)
    ) {
      setInputError("请选择不超过 50 MB 的 PNG、JPEG 或 WebP 图片。");
      return;
    }
    setInputError("");
    onChange(next);
  }
  const preview = useObjectUrl(file);
  return (
    <div className="image-input">
      <label
        className="drop-zone"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          selectFile(event.dataTransfer.files?.[0] || null);
        }}
      >
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => selectFile(event.target.files?.[0] || null)}
        />
        <Upload size={24} />
        <strong>{file ? "更换图片" : "选择或拖入图片"}</strong>
        <span>PNG、JPEG、WebP，最大 50 MB</span>
      </label>
      {inputError && <Status tone="error">{inputError}</Status>}
      {file && (
        <div className="input-preview">
          <img src={preview} alt="待处理图片预览" />
          <div>
            <strong>{file.name}</strong>
            <span>{formatBytes(file.size)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Output({
  blob,
  filename,
  busy,
}: {
  blob: Blob | null;
  filename: string;
  busy: boolean;
}) {
  const url = useObjectUrl(blob);
  return (
    <div className="result-panel image-output">
      <div className="result-panel__head">
        <span>输出预览</span>
        {blob && <small>{formatBytes(blob.size)}</small>}
      </div>
      {busy ? (
        <div className="processing-state">
          <LoaderCircle className="spin" />
          <p>正在本地处理</p>
        </div>
      ) : url ? (
        <img src={url} alt="处理结果预览" />
      ) : (
        <div className="empty-result">
          <FileImage size={28} />
          处理结果会显示在这里
        </div>
      )}
      <button
        className="primary-action"
        disabled={!blob || busy}
        onClick={() => blob && downloadBlob(blob, filename)}
      >
        <Download size={17} />
        下载结果
      </button>
    </div>
  );
}

function BasicImageTool({ tool }: { tool: ToolDefinition }) {
  const [file, setFile] = useState<File | null>(null);
  const [quality, setQuality] = useState(0.82);
  const [maxSize, setMaxSize] = useState(1920);
  const [width, setWidth] = useState(1280);
  const [height, setHeight] = useState(720);
  const [lockRatio, setLockRatio] = useState(true);
  const originalRatio = useRef(16 / 9);
  const [format, setFormat] = useState("image/webp");
  const [rotation, setRotation] = useState(0);
  const [cropX, setCropX] = useState(0);
  const [cropY, setCropY] = useState(0);
  const [cropWidth, setCropWidth] = useState(100);
  const [cropHeight, setCropHeight] = useState(100);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function process() {
    if (!file) return;
    if (
      tool.id === "image-crop-rotate" &&
      (cropX < 0 ||
        cropY < 0 ||
        cropWidth < 1 ||
        cropHeight < 1 ||
        cropX + cropWidth > 100 ||
        cropY + cropHeight > 100)
    ) {
      setError("裁剪范围超出原图，请调整起点或裁剪宽高。");
      return;
    }
    setBusy(true);
    setError("");
    setBlob(null);
    try {
      if (tool.id === "image-compress") {
        const { default: imageCompression } =
          await import("browser-image-compression");
        const compressed = await imageCompression(file, {
          maxSizeMB: Math.max(0.1, (file.size / 1024 / 1024) * quality),
          maxWidthOrHeight: maxSize,
          initialQuality: quality,
          useWebWorker: true,
        });
        setBlob(compressed);
        return;
      }
      const image = await imageFromFile(file);
      const sourceX =
        tool.id === "image-crop-rotate"
          ? (image.naturalWidth * cropX) / 100
          : 0;
      const sourceY =
        tool.id === "image-crop-rotate"
          ? (image.naturalHeight * cropY) / 100
          : 0;
      const sourceWidth =
        tool.id === "image-crop-rotate"
          ? (image.naturalWidth * cropWidth) / 100
          : image.naturalWidth;
      const sourceHeight =
        tool.id === "image-crop-rotate"
          ? (image.naturalHeight * cropHeight) / 100
          : image.naturalHeight;
      let targetWidth = tool.id === "image-resize" ? width : sourceWidth;
      let targetHeight = tool.id === "image-resize" ? height : sourceHeight;
      if (
        ![targetWidth, targetHeight].every(
          (value) => Number.isFinite(value) && value >= 1 && value <= 12000,
        ) ||
        targetWidth * targetHeight > 40_000_000
      )
        throw new Error("宽高需在 1–12000 像素内，且总像素不超过 4000 万。");
      const quarterTurn =
        tool.id === "image-crop-rotate" && Math.abs(rotation) % 180 === 90;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(quarterTurn ? targetHeight : targetWidth);
      canvas.height = Math.round(quarterTurn ? targetWidth : targetHeight);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("当前浏览器无法创建图像画布。");
      if (format === "image/jpeg") {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((rotation * Math.PI) / 180);
      context.drawImage(
        image,
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,
        -targetWidth / 2,
        -targetHeight / 2,
        targetWidth,
        targetHeight,
      );
      setBlob(await canvasToBlob(canvas, format, quality));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "图像处理失败。");
    } finally {
      setBusy(false);
    }
  }

  const extension =
    format === "image/png" ? "png" : format === "image/jpeg" ? "jpg" : "webp";
  return (
    <ToolFrame
      tool={tool}
      note="处理过程留在浏览器内。超大图片可能受浏览器内存限制。"
    >
      <div className="split-workspace">
        <div className="control-panel">
          <ImageInput
            file={file}
            onChange={(next) => {
              setFile(next);
              setBlob(null);
              if (next)
                imageFromFile(next)
                  .then((image) => {
                    originalRatio.current =
                      image.naturalWidth / image.naturalHeight;
                    setWidth(image.naturalWidth);
                    setHeight(image.naturalHeight);
                  })
                  .catch(() =>
                    setError("无法读取图片，请换用 PNG、JPEG 或 WebP。"),
                  );
            }}
          />
          {tool.id === "image-compress" && (
            <>
              <Field label={`输出质量 ${Math.round(quality * 100)}%`}>
                <input
                  type="range"
                  min="0.3"
                  max="0.95"
                  step="0.05"
                  value={quality}
                  onChange={(event) => setQuality(Number(event.target.value))}
                />
              </Field>
              <Field label="最长边限制">
                <GlideSelect
                  value={maxSize}
                  onChange={(event) => setMaxSize(Number(event.target.value))}
                >
                  <option value={1280}>1280 px</option>
                  <option value={1920}>1920 px</option>
                  <option value={2560}>2560 px</option>
                  <option value={4096}>4096 px</option>
                </GlideSelect>
              </Field>
            </>
          )}
          {tool.id === "image-resize" && (
            <>
              <div className="inline-fields">
                <Field label="宽度">
                  <ScrubNumberField
                    min={1}
                    max={12000}
                    value={width}
                    onValueChange={(next) => {
                      setWidth(next);
                      if (lockRatio)
                        setHeight(
                          Math.max(1, Math.round(next / originalRatio.current)),
                        );
                    }}
                  />
                </Field>
                <Field label="高度">
                  <ScrubNumberField
                    min={1}
                    max={12000}
                    value={height}
                    onValueChange={(next) => {
                      setHeight(next);
                      if (lockRatio)
                        setWidth(
                          Math.max(1, Math.round(next * originalRatio.current)),
                        );
                    }}
                  />
                </Field>
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={lockRatio}
                  onChange={(event) => setLockRatio(event.target.checked)}
                />
                保持原图比例
              </label>
            </>
          )}
          {tool.id === "image-crop-rotate" && (
            <>
              <div className="inline-fields">
                <Field label="左侧起点 %">
                  <ScrubNumberField
                    min={0}
                    max={99}
                    value={cropX}
                    onValueChange={setCropX}
                  />
                </Field>
                <Field label="顶部起点 %">
                  <ScrubNumberField
                    min={0}
                    max={99}
                    value={cropY}
                    onValueChange={setCropY}
                  />
                </Field>
              </div>
              <div className="inline-fields">
                <Field label="裁剪宽度 %">
                  <ScrubNumberField
                    min={1}
                    max={Math.max(1, 100 - cropX)}
                    value={cropWidth}
                    onValueChange={setCropWidth}
                  />
                </Field>
                <Field label="裁剪高度 %">
                  <ScrubNumberField
                    min={1}
                    max={Math.max(1, 100 - cropY)}
                    value={cropHeight}
                    onValueChange={setCropHeight}
                  />
                </Field>
              </div>
              <Field label="旋转">
                <GlideSelect
                  value={rotation}
                  onChange={(event) => setRotation(Number(event.target.value))}
                >
                  <option value={0}>不旋转</option>
                  <option value={90}>顺时针 90°</option>
                  <option value={180}>180°</option>
                  <option value={270}>顺时针 270°</option>
                </GlideSelect>
              </Field>
            </>
          )}
          {tool.id !== "image-compress" && (
            <>
              <Field label="输出格式">
                <GlideSelect
                  value={format}
                  onChange={(event) => setFormat(event.target.value)}
                >
                  <option value="image/webp">WebP</option>
                  <option value="image/jpeg">JPEG</option>
                  <option value="image/png">PNG</option>
                </GlideSelect>
              </Field>
              {format !== "image/png" && (
                <Field label={`输出质量 ${Math.round(quality * 100)}%`}>
                  <input
                    type="range"
                    min="0.4"
                    max="1"
                    step="0.05"
                    value={quality}
                    onChange={(event) => setQuality(Number(event.target.value))}
                  />
                </Field>
              )}
            </>
          )}
          {error && <Status tone="error">{error}</Status>}
          <button
            className="primary-action"
            disabled={!file || busy}
            onClick={process}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <Sparkles size={17} />
            )}
            开始处理
          </button>
        </div>
        <Output
          blob={blob}
          filename={`${stem(file?.name || "image")}-${tool.slug}.${tool.id === "image-compress" ? file?.name.split(".").pop() || "jpg" : extension}`}
          busy={busy}
        />
      </div>
    </ToolFrame>
  );
}

function OcrTool({ tool }: { tool: ToolDefinition }) {
  const outputId = useId();
  const activeWorker = useRef<Awaited<
    ReturnType<(typeof import("tesseract.js"))["createWorker"]>
  > | null>(null);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      void activeWorker.current?.terminate();
    },
    [],
  );
  const [file, setFile] = useState<File | null>(null);
  const [language, setLanguage] = useState("chi_sim+eng");
  const [text, setText] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function recognize() {
    if (!file) return;
    setBusy(true);
    setError("");
    setText("");
    setProgress(0);
    const requestId = ++generation.current;
    let worker: Awaited<
      ReturnType<(typeof import("tesseract.js"))["createWorker"]>
    > | null = null;
    try {
      if (requestId !== generation.current) return;
      worker = await createLocalOcrWorker(language, (percent) => {
        if (requestId === generation.current) setProgress(percent);
      });
      if (requestId !== generation.current) return;
      activeWorker.current = worker;
      const result = await worker.recognize(file);
      if (requestId === generation.current) setText(result.data.text.trim());
    } catch (caught) {
      if (requestId === generation.current)
        setError(
          caught instanceof Error
            ? caught.message
            : "OCR 识别失败，请检查网络和图片清晰度。",
        );
    } finally {
      await worker?.terminate().catch(() => {});
      if (activeWorker.current === worker) activeWorker.current = null;
      if (requestId === generation.current) setBusy(false);
    }
  }
  return (
    <ToolFrame
      tool={tool}
      note="首次使用会下载 OCR Worker 与语言模型，随后由浏览器缓存。图片不会上传 NAS。"
    >
      <div className="stack-workspace">
        <div className="control-panel">
          <ImageInput file={file} onChange={setFile} />
          <Field label="识别语言">
            <GlideSelect
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
            >
              <option value="chi_sim+eng">简体中文 + 英文</option>
              <option value="chi_sim">简体中文</option>
              <option value="eng">英文</option>
            </GlideSelect>
          </Field>
          {busy && <ProgressBlock label="模型处理进度" progress={progress} />}
          {error && <Status tone="error">{error}</Status>}
          <button
            className="primary-action"
            onClick={recognize}
            disabled={!file || busy}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <ScanText size={17} />
            )}
            {busy ? "正在识别" : "开始识别"}
          </button>
          {busy && (
            <button
              className="secondary-action"
              onClick={() => {
                generation.current++;
                void activeWorker.current?.terminate();
                activeWorker.current = null;
                setBusy(false);
              }}
            >
              取消识别
            </button>
          )}
        </div>
        <div className="result-panel">
          <div className="result-panel__head">
            <label htmlFor={outputId}>识别文本</label>
            <small>{text.length} 字符</small>
          </div>
          <textarea
            id={outputId}
            rows={16}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="识别结果会显示在这里，可继续修改"
          />
          <div className="action-row">
            <button
              className="secondary-action"
              disabled={!text}
              onClick={() =>
                copyText(text).catch((error) => setError(error.message))
              }
            >
              复制文本
            </button>
            <button
              className="secondary-action"
              disabled={!text}
              onClick={() =>
                downloadBlob(
                  new Blob([text], { type: "text/plain;charset=utf-8" }),
                  "ocr-result.txt",
                )
              }
            >
              下载 TXT
            </button>
          </div>
        </div>
      </div>
    </ToolFrame>
  );
}

function BackgroundTool({ tool }: { tool: ToolDefinition }) {
  const [file, setFile] = useState<File | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState("");
  const workerRef = useRef<Worker | null>(null);
  useEffect(() => () => workerRef.current?.terminate(), []);
  async function process() {
    if (!file) return;
    setBusy(true);
    setError("");
    setBlob(null);
    setProgress(0);
    try {
      const worker = new Worker(
        new URL("../workers/background.worker.ts", import.meta.url),
        { type: "module" },
      );
      workerRef.current = worker;
      const result = await new Promise<Blob>((resolve, reject) => {
        worker.onmessage = ({ data }) => {
          if (data.type === "progress") {
            setProgress(data.value);
            setPhase(data.phase);
          }
          if (data.type === "done") resolve(data.blob);
          if (data.type === "error") reject(new Error(data.message));
        };
        worker.onerror = () =>
          reject(
            new Error("去背景模型加载失败，请检查网络和浏览器内存后重试。"),
          );
        worker.postMessage({ file });
      });
      setBlob(result);
      setProgress(100);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "背景移除失败，请更换图片后重试。",
      );
    } finally {
      workerRef.current?.terminate();
      workerRef.current = null;
      setBusy(false);
    }
  }
  return (
    <ToolFrame
      tool={tool}
      note="BiRefNet 模型在浏览器 Worker 内运行。首次需下载约 224 MB 模型，CPU 推理可能耗时数分钟；图片不会上传。"
    >
      <div className="split-workspace">
        <div className="control-panel">
          <ImageInput
            file={file}
            onChange={(next) => {
              setFile(next);
              setBlob(null);
            }}
          />
          {busy && (
            <ProgressBlock
              label={phase || "模型加载与处理"}
              progress={progress}
            />
          )}
          {error && <Status tone="error">{error}</Status>}
          <button
            className="primary-action"
            onClick={process}
            disabled={!file || busy}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <Sparkles size={17} />
            )}
            {busy ? "正在去除背景" : "开始去背景"}
          </button>
          {busy && (
            <button
              className="secondary-action"
              onClick={() => {
                workerRef.current?.terminate();
                workerRef.current = null;
                setBusy(false);
                setPhase("");
              }}
            >
              取消处理
            </button>
          )}
        </div>
        <Output
          blob={blob}
          filename={`${stem(file?.name || "image")}-no-bg.png`}
          busy={busy}
        />
      </div>
    </ToolFrame>
  );
}

function ImageWatermarkTool({ tool }: { tool: ToolDefinition }) {
  const generation = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [settings, setSettings] = useState(defaultWatermarkSettings);
  const [format, setFormat] = useState("image/png");
  const [quality, setQuality] = useState(0.92);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const render = useCallback(
    async (requestId: number, showBusy: boolean) => {
      if (!file) return;
      const options = normalizeWatermarkSettings(settings);
      if (!options.text.trim()) {
        setBlob(null);
        if (showBusy) setError("请填写水印文字。");
        return;
      }
      if (showBusy) setBusy(true);
      setError("");
      try {
        const image = await imageFromFile(file);
        if (requestId !== generation.current) return;
        if (
          ![image.naturalWidth, image.naturalHeight].every(
            (value) => Number.isFinite(value) && value >= 1 && value <= 12000,
          ) ||
          image.naturalWidth * image.naturalHeight > 40_000_000
        )
          throw new Error("宽高需在 1–12000 像素内，且总像素不超过 4000 万。");
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("当前浏览器无法创建图像画布。");
        if (format === "image/jpeg") {
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, canvas.width, canvas.height);
        }
        context.drawImage(image, 0, 0);
        drawWatermark(context, canvas.width, canvas.height, options);
        const next = await canvasToBlob(canvas, format, quality);
        if (requestId !== generation.current) return;
        setBlob(next);
      } catch (caught) {
        if (requestId !== generation.current) return;
        setBlob(null);
        setError(
          caught instanceof Error ? caught.message : "图像水印处理失败。",
        );
      } finally {
        if (requestId === generation.current && showBusy) setBusy(false);
      }
    },
    [file, settings, format, quality],
  );

  useEffect(() => {
    if (!file) {
      setBlob(null);
      return;
    }
    const requestId = ++generation.current;
    const timer = window.setTimeout(() => {
      void render(requestId, false);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [file, render]);

  const extension =
    format === "image/png" ? "png" : format === "image/jpeg" ? "jpg" : "webp";
  return (
    <ToolFrame
      tool={tool}
      note="水印在浏览器画布上绘制，图片不会上传。中文默认使用系统宋体或微软雅黑。"
    >
      <div className="split-workspace">
        <div className="control-panel">
          <ImageInput
            file={file}
            onChange={(next) => {
              generation.current += 1;
              setFile(next);
              setBlob(null);
              setError("");
              setBusy(false);
            }}
          />
          <WatermarkFields settings={settings} onChange={setSettings} />
          <Field label="输出格式">
            <GlideSelect
              value={format}
              onChange={(event) => setFormat(event.target.value)}
            >
              <option value="image/png">PNG</option>
              <option value="image/jpeg">JPEG</option>
              <option value="image/webp">WebP</option>
            </GlideSelect>
          </Field>
          {format !== "image/png" && (
            <Field label={`输出质量 ${Math.round(quality * 100)}%`}>
              <input
                type="range"
                min="0.4"
                max="1"
                step="0.05"
                value={quality}
                onChange={(event) => setQuality(Number(event.target.value))}
              />
            </Field>
          )}
          {error && <Status tone="error">{error}</Status>}
          <button
            className="primary-action"
            disabled={!file || busy}
            onClick={() => {
              const requestId = ++generation.current;
              void render(requestId, true);
            }}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <Sparkles size={17} />
            )}
            {busy ? "正在处理" : "开始处理"}
          </button>
        </div>
        <div className="preview-column">
          <WatermarkPreview settings={settings} kind="image" file={file} />
          <Output
            blob={blob}
            filename={`${stem(file?.name || "image")}-watermark.${extension}`}
            busy={busy}
          />
        </div>
      </div>
    </ToolFrame>
  );
}

function CollageTool({ tool }: { tool: ToolDefinition }) {
  const [files, setFiles] = useState<File[]>([]);
  const [layout, setLayout] = useState<"two-up" | "grid">("two-up");
  const [cropWhite, setCropWhite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState<Blob | null>(null);
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [pages, setPages] = useState(0);
  const generation = useRef(0);
  const previewUrl = useObjectUrl(preview);
  const perPage = layout === "two-up" ? 2 : 9;

  function addFiles(incoming: File[]) {
    const accepted = incoming.filter((file) => isCollageSource(file));
    const rejected = incoming.filter((file) => !isCollageSource(file));
    if (rejected.length) {
      setError(
        `已忽略不支持的文件：${rejected.map((file) => file.name).join("、")}。`,
      );
    } else {
      setError("");
    }
    if (!accepted.length) return;
    setFiles((current) => [...current, ...accepted].slice(0, 36));
    setPreview(null);
    setPdf(null);
    setPages(0);
  }

  async function compose() {
    if (!files.length) return;
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > 300 * 1024 * 1024) {
      setError("所选文件总计超过 300 MB，请拆分处理。");
      return;
    }
    const requestId = ++generation.current;
    setBusy(true);
    setError("");
    setPreview(null);
    setPdf(null);
    setProgress(0);
    try {
      const sources: HTMLCanvasElement[] = [];
      for (const [index, file] of files.entries()) {
        if (requestId !== generation.current) return;
        let canvas = await canvasFromFile(file);
        if (cropWhite) canvas = cropWhiteCanvas(canvas);
        sources.push(canvas);
        setProgress(Math.round(((index + 1) / files.length) * 80));
      }
      if (requestId !== generation.current) return;
      const composed =
        layout === "two-up"
          ? composeTwoUpPages(sources)
          : composeGrid3x3Pages(sources);
      if (!composed.length) throw new Error("没有可拼版的页面。");
      setProgress(90);
      const [first, pdfBlob] = await Promise.all([
        canvasToBlob(composed[0], "image/jpeg", 0.88),
        canvasesToPdf(composed),
      ]);
      if (requestId !== generation.current) return;
      setPreview(first);
      setPdf(pdfBlob);
      setPages(composed.length);
      setProgress(100);
    } catch (caught) {
      if (requestId === generation.current) {
        setError(caught instanceof Error ? caught.message : "拼版失败。");
      }
    } finally {
      if (requestId === generation.current) setBusy(false);
    }
  }

  return (
    <ToolFrame
      tool={tool}
      note="两联适合打印报销发票；九宫格会按格子裁切填满。PDF 与图片只在浏览器处理，不会上传。"
    >
      <div className="split-workspace">
        <div className="control-panel">
          <div
            className="drop-zone"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              addFiles(Array.from(event.dataTransfer.files || []));
            }}
          >
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              multiple
              onChange={(event) => {
                addFiles(Array.from(event.target.files || []));
                event.currentTarget.value = "";
              }}
            />
            <Upload size={24} />
            <strong>{files.length ? "继续添加文件" : "选择或拖入发票"}</strong>
            <span>PNG、JPEG、WebP 或 PDF 首页，最多 36 张</span>
          </div>
          {files.length > 0 && (
            <div className="file-list">
              {files.map((file, index) => (
                <div key={fileIdentity(file)}>
                  <FileImage size={17} />
                  <span>
                    <strong>
                      {index + 1}. {file.name}
                    </strong>
                    <small>{formatBytes(file.size)}</small>
                  </span>
                  <button
                    className="quiet-action"
                    type="button"
                    aria-label={`移除 ${file.name}`}
                    onClick={() => {
                      setFiles((current) =>
                        current.filter((item) => item !== file),
                      );
                      setPreview(null);
                      setPdf(null);
                      setPages(0);
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <Field label="拼版方式">
            <GlideSelect
              value={layout}
              onChange={(event) =>
                setLayout(event.target.value === "grid" ? "grid" : "two-up")
              }
            >
              <option value="two-up">两联发票（每页 2 张）</option>
              <option value="grid">九宫格（每页 9 张）</option>
            </GlideSelect>
          </Field>
          <label className="check-row">
            <input
              type="checkbox"
              checked={cropWhite}
              onChange={(event) => setCropWhite(event.target.checked)}
            />
            裁掉周围白边
          </label>
          <p className="field">
            <small>
              已选 {files.length} 张，将生成 {pageCount(files.length, perPage)}{" "}
              页 A4。
            </small>
          </p>
          {busy && (
            <div className="progress-block">
              <div>
                <span>拼版进度</span>
                <strong>{progress}%</strong>
              </div>
              <i>
                <b style={{ width: `${progress}%` }} />
              </i>
            </div>
          )}
          {error && <Status tone="error">{error}</Status>}
          <div className="action-row">
            <button
              className="primary-action"
              disabled={!files.length || busy}
              onClick={() => void compose()}
            >
              {busy ? (
                <LoaderCircle className="spin" size={17} />
              ) : (
                <LayoutGrid size={17} />
              )}
              {busy ? "正在拼版" : "开始拼版"}
            </button>
            <button
              className="quiet-action"
              type="button"
              disabled={!files.length || busy}
              onClick={() => {
                generation.current += 1;
                setFiles([]);
                setPreview(null);
                setPdf(null);
                setPages(0);
                setError("");
                setBusy(false);
              }}
            >
              清空
            </button>
          </div>
        </div>
        <div className="result-panel image-output">
          <div className="result-panel__head">
            <span>拼版预览</span>
            {pdf && (
              <small>
                {pages} 页 · {formatBytes(pdf.size)}
              </small>
            )}
          </div>
          {busy ? (
            <div className="processing-state">
              <LoaderCircle className="spin" />
              <p>正在本地拼版</p>
            </div>
          ) : previewUrl ? (
            <img src={previewUrl} alt="拼版首页预览" />
          ) : (
            <div className="empty-result">
              <FileImage size={28} />
              处理后的 A4 首页会显示在这里
            </div>
          )}
          <button
            className="primary-action"
            disabled={!pdf || busy}
            onClick={() =>
              pdf &&
              downloadBlob(pdf, `invoice-collage-${layout}-${pages}p.pdf`)
            }
          >
            <Download size={17} />
            下载 A4 PDF
          </button>
        </div>
      </div>
    </ToolFrame>
  );
}

export default function ImageTools({ tool }: { tool: ToolDefinition }) {
  if (tool.id === "image-ocr") return <OcrTool tool={tool} />;
  if (tool.id === "image-remove-background")
    return <BackgroundTool tool={tool} />;
  if (tool.id === "image-watermark") return <ImageWatermarkTool tool={tool} />;
  if (tool.id === "image-collage") return <CollageTool tool={tool} />;
  return <BasicImageTool tool={tool} />;
}
