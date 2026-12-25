import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  FileArchive,
  FileText,
  LoaderCircle,
  Table2,
  Upload,
} from "lucide-react";
import JSZip from "jszip";
import { degrees, PDFDocument } from "pdf-lib";
import { GlideSelect } from "../components/GlideSelect";
import { Field, Status, ToolFrame } from "../components/ToolFrame";
import { WatermarkFields } from "../components/WatermarkFields";
import { WatermarkPreview } from "../components/WatermarkPreview";
import { fileIdentity } from "../lib/file-identity";
import {
  canvasToBlob,
  downloadBlob,
  formatBytes,
  imageFromFile,
  stem,
} from "../lib/files";
import {
  DEFAULT_REMARK,
  REASON_OPTIONS,
  buildInvoiceRow,
  formatMoneyFromCents,
  invoiceCsv,
  invoiceXlsx,
  parseCents,
  sumCents,
  type InvoiceRow,
} from "../lib/invoice";
import { createLocalOcrWorker } from "../lib/ocr";
import {
  isPdfFile,
  loadPdfDocument,
  openPdfPreview,
  pdfPageText,
  renderPdfFirstPage,
  type PdfPreviewSession,
} from "../lib/pdf-page";
import { parsePageRanges, rangeFileStem, rangeIndices } from "../lib/pdf-split";
import type { ToolDefinition } from "../lib/tools";
import {
  defaultWatermarkSettings,
  drawWatermark,
  normalizeWatermarkSettings,
  WATERMARK_PREVIEW_LONG_EDGE,
  type WatermarkSettings,
} from "../lib/watermark";

function pdfPreviewKey(file: File) {
  return `${file.name}\0${file.size}\0${file.lastModified}`;
}

function PdfWatermarkPreview({
  settings,
  file,
}: {
  settings: WatermarkSettings;
  file: File | null;
}) {
  const sessionRef = useRef<{
    key: string;
    session: PdfPreviewSession;
  } | null>(null);
  const gateRef = useRef<Promise<void>>(Promise.resolve());
  const generation = useRef(0);

  const renderPage = useCallback((current: File, pageNumber: number) => {
    const stamp = generation.current;
    const job = gateRef.current
      .catch(() => {})
      .then(async () => {
        const key = pdfPreviewKey(current);
        if (sessionRef.current?.key !== key) {
          const next = await openPdfPreview(current);
          if (stamp !== generation.current) {
            await next.close();
            throw new Error("预览已取消。");
          }
          const previous = sessionRef.current;
          sessionRef.current = { key, session: next };
          await previous?.session.close();
        }
        const session = sessionRef.current?.session;
        if (!session || stamp !== generation.current)
          throw new Error("预览已取消。");
        const safePage = Math.min(
          Math.max(1, Math.trunc(pageNumber) || 1),
          session.pageCount,
        );
        return {
          canvas: await session.render(
            safePage,
            4,
            WATERMARK_PREVIEW_LONG_EDGE,
          ),
          pageCount: session.pageCount,
        };
      });
    gateRef.current = job.then(
      () => {},
      () => {},
    );
    return job;
  }, []);

  useEffect(() => {
    if (file) return;
    generation.current += 1;
    const session = sessionRef.current;
    sessionRef.current = null;
    void session?.session.close();
  }, [file]);

  useEffect(
    () => () => {
      generation.current += 1;
      void sessionRef.current?.session.close();
      sessionRef.current = null;
    },
    [],
  );

  return (
    <WatermarkPreview
      settings={settings}
      kind="pdf"
      file={file}
      renderPage={renderPage}
    />
  );
}

async function loadPdf(file: File) {
  try {
    return await PDFDocument.load(await file.arrayBuffer());
  } catch {
    throw new Error("无法读取 PDF。请确认文件未损坏且没有密码保护。");
  }
}

async function pdfFromPageIndices(source: PDFDocument, indices: number[]) {
  const target = await PDFDocument.create();
  const pages = await target.copyPages(source, indices);
  pages.forEach((page) => target.addPage(page));
  return target.save({ useObjectStreams: true });
}

function loadPdfJs(file: File) {
  return loadPdfDocument(file);
}

function PdfInput({
  files,
  multiple = false,
  accept = "application/pdf",
  onChange,
}: {
  files: File[];
  multiple?: boolean;
  accept?: string;
  onChange: (files: File[]) => void;
}) {
  return (
    <div className="pdf-input">
      <label className="drop-zone">
        <input
          type="file"
          accept={accept}
          multiple={multiple}
          onChange={(event) => onChange(Array.from(event.target.files || []))}
        />
        <Upload size={24} />
        <strong>
          {files.length
            ? "重新选择文件"
            : multiple
              ? "选择多个文件"
              : "选择文件"}
        </strong>
        <span>
          {accept.includes("image")
            ? accept.includes("pdf")
              ? "PDF 或 PNG、JPEG、WebP，在浏览器中处理"
              : "支持 PNG、JPEG 与 WebP"
            : "PDF 文件在浏览器中处理"}
        </span>
      </label>
      {files.length > 0 && (
        <div className="file-list">
          {files.map((file) => (
            <div key={fileIdentity(file)}>
              <FileText size={17} />
              <span>
                <strong>{file.name}</strong>
                <small>{formatBytes(file.size)}</small>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PdfResult({
  blob,
  filename,
  label,
}: {
  blob: Blob | null;
  filename: string;
  label: string;
}) {
  return (
    <div className="result-panel pdf-result">
      <div className="result-panel__head">
        <span>处理结果</span>
        {blob && <small>{formatBytes(blob.size)}</small>}
      </div>
      {blob ? (
        <div className="file-result">
          <FileArchive size={34} />
          <strong>{filename}</strong>
          <span>{label}</span>
        </div>
      ) : (
        <div className="empty-result">
          <FileText size={28} />
          选择文件并设置参数
        </div>
      )}
      <button
        className="primary-action"
        disabled={!blob}
        onClick={() => blob && downloadBlob(blob, filename)}
      >
        <Download size={17} />
        下载结果
      </button>
    </div>
  );
}

function PdfWatermarkTool({ tool }: { tool: ToolDefinition }) {
  const [files, setFiles] = useState<File[]>([]);
  const [settings, setSettings] = useState(defaultWatermarkSettings);
  const [output, setOutput] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [quality, setQuality] = useState(0.88);
  const [scale, setScale] = useState(1.35);

  async function run() {
    const file = files[0];
    if (!file) return;
    const options = normalizeWatermarkSettings(settings);
    if (!options.text.trim()) {
      setError("请填写水印文字。");
      return;
    }
    setBusy(true);
    setError("");
    setOutput(null);
    setProgress(0);
    let renderedDocument: Awaited<ReturnType<typeof loadPdfJs>> | undefined;
    try {
      if (file.size > 300 * 1024 * 1024)
        throw new Error("所选文件总计超过 300 MB，请拆分处理。");
      const source = (renderedDocument = await loadPdfJs(file));
      const target = await PDFDocument.create();
      for (let index = 1; index <= source.numPages; index += 1) {
        const page = await source.getPage(index);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("无法创建页面画布。");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        drawWatermark(context, canvas.width, canvas.height, options);
        const image = await target.embedJpg(
          new Uint8Array(
            await (
              await canvasToBlob(canvas, "image/jpeg", quality)
            ).arrayBuffer(),
          ),
        );
        const originalSize = page.getViewport({ scale: 1 });
        const outputPage = target.addPage([
          originalSize.width,
          originalSize.height,
        ]);
        outputPage.drawImage(image, {
          x: 0,
          y: 0,
          width: originalSize.width,
          height: originalSize.height,
        });
        setProgress(Math.round((index / source.numPages) * 100));
      }
      setOutput(
        new Blob(
          [(await target.save({ useObjectStreams: true })) as BlobPart],
          { type: "application/pdf" },
        ),
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? /password|encrypt/i.test(caught.message)
            ? "无法读取 PDF。请确认文件未损坏且没有密码保护。"
            : caught.message
          : "PDF 水印处理失败。",
      );
    } finally {
      await renderedDocument?.loadingTask.destroy().catch(() => {});
      setBusy(false);
    }
  }

  return (
    <ToolFrame
      tool={tool}
      note="会将每一页渲染为图像后再叠水印，文字将不可选，链接和表单可能丢失。处理在浏览器内完成，文件不会上传。"
    >
      <div className="split-workspace">
        <div className="control-panel">
          <PdfInput
            files={files}
            onChange={(next) => {
              setFiles(next);
              setOutput(null);
            }}
          />
          <WatermarkFields settings={settings} onChange={setSettings} />
          <Field label={`渲染清晰度 ${scale.toFixed(2)}×`}>
            <input
              type="range"
              min="0.8"
              max="2"
              step="0.05"
              value={scale}
              onChange={(event) => setScale(Number(event.target.value))}
            />
          </Field>
          <Field label={`JPEG 质量 ${Math.round(quality * 100)}%`}>
            <input
              type="range"
              min="0.5"
              max="0.95"
              step="0.01"
              value={quality}
              onChange={(event) => setQuality(Number(event.target.value))}
            />
          </Field>
          {busy && (
            <div className="progress-block">
              <div>
                <span>页面处理进度</span>
                <strong>{progress}%</strong>
              </div>
              <i>
                <b style={{ width: `${progress}%` }} />
              </i>
            </div>
          )}
          {error && <Status tone="error">{error}</Status>}
          <button
            className="primary-action"
            disabled={!files.length || busy}
            onClick={() => void run()}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <FileText size={17} />
            )}
            {busy ? "正在处理，请勿关闭页面" : "开始处理"}
          </button>
        </div>
        <div className="preview-column">
          <PdfWatermarkPreview settings={settings} file={files[0] ?? null} />
          <PdfResult
            blob={output}
            filename={`${stem(files[0]?.name || "document")}-watermark.pdf`}
            label="PDF 文档"
          />
        </div>
      </div>
    </ToolFrame>
  );
}

function GenericPdfTool({ tool }: { tool: ToolDefinition }) {
  const [files, setFiles] = useState<File[]>([]);
  const [output, setOutput] = useState<Blob | null>(null);
  const [filename, setFilename] = useState("output.pdf");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [order, setOrder] = useState("");
  const [rotation, setRotation] = useState(0);
  const [quality, setQuality] = useState(0.72);
  const [scale, setScale] = useState(1.35);
  const [splitMode, setSplitMode] = useState<"pages" | "ranges">("pages");
  const [pageRanges, setPageRanges] = useState("");

  const needsMultiple = tool.id === "pdf-merge" || tool.id === "images-to-pdf";
  const imageInput = tool.id === "images-to-pdf";

  async function run() {
    if (!files.length) return;
    setBusy(true);
    setError("");
    setOutput(null);
    let renderedDocument: Awaited<ReturnType<typeof loadPdfJs>> | undefined;
    try {
      if (
        files.reduce((total, file) => total + file.size, 0) >
        300 * 1024 * 1024
      )
        throw new Error("所选文件总计超过 300 MB，请拆分处理。");
      if (tool.id === "pdf-merge") {
        const target = await PDFDocument.create();
        for (const file of files) {
          const source = await loadPdf(file);
          const pages = await target.copyPages(source, source.getPageIndices());
          pages.forEach((page) => target.addPage(page));
        }
        setOutput(
          new Blob(
            [(await target.save({ useObjectStreams: true })) as BlobPart],
            { type: "application/pdf" },
          ),
        );
        setFilename("merged.pdf");
      } else if (tool.id === "pdf-split") {
        const source = await loadPdf(files[0]);
        if (splitMode === "ranges") {
          const ranges = parsePageRanges(pageRanges, source.getPageCount());
          if (ranges.length === 1) {
            setOutput(
              new Blob(
                [
                  (await pdfFromPageIndices(
                    source,
                    rangeIndices(ranges[0]),
                  )) as BlobPart,
                ],
                { type: "application/pdf" },
              ),
            );
            setFilename(
              `${stem(files[0].name)}-${rangeFileStem(ranges[0])}.pdf`,
            );
          } else {
            const zip = new JSZip();
            for (const range of ranges) {
              zip.file(
                `${rangeFileStem(range)}.pdf`,
                await pdfFromPageIndices(source, rangeIndices(range)),
              );
            }
            setOutput(
              await zip.generateAsync({ type: "blob", compression: "DEFLATE" }),
            );
            setFilename(`${stem(files[0].name)}-ranges.zip`);
          }
        } else {
          const zip = new JSZip();
          for (let index = 0; index < source.getPageCount(); index += 1) {
            zip.file(
              `page-${String(index + 1).padStart(3, "0")}.pdf`,
              await pdfFromPageIndices(source, [index]),
            );
          }
          setOutput(
            await zip.generateAsync({ type: "blob", compression: "DEFLATE" }),
          );
          setFilename(`${stem(files[0].name)}-pages.zip`);
        }
      } else if (tool.id === "pdf-organize") {
        const source = await loadPdf(files[0]);
        const count = source.getPageCount();
        const indices = order.trim()
          ? order.split(",").map((value) => Number(value.trim()) - 1)
          : Array.from({ length: count }, (_, index) => index);
        if (
          !indices.length ||
          indices.some(
            (index) => !Number.isInteger(index) || index < 0 || index >= count,
          )
        )
          throw new Error(`页面顺序只能填写 1 到 ${count}，例如 3,1,2。`);
        const target = await PDFDocument.create();
        const pages = await target.copyPages(source, indices);
        pages.forEach((page) => {
          if (rotation)
            page.setRotation(
              degrees((page.getRotation().angle + rotation) % 360),
            );
          target.addPage(page);
        });
        setOutput(
          new Blob(
            [(await target.save({ useObjectStreams: true })) as BlobPart],
            { type: "application/pdf" },
          ),
        );
        setFilename(`${stem(files[0].name)}-organized.pdf`);
      } else if (tool.id === "images-to-pdf") {
        const target = await PDFDocument.create();
        for (const file of files) {
          const image = await imageFromFile(file);
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("无法创建图片画布。");
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0);
          const jpg = new Uint8Array(
            await (
              await canvasToBlob(canvas, "image/jpeg", 0.92)
            ).arrayBuffer(),
          );
          const embedded = await target.embedJpg(jpg);
          const page = target.addPage([embedded.width, embedded.height]);
          page.drawImage(embedded, {
            x: 0,
            y: 0,
            width: embedded.width,
            height: embedded.height,
          });
        }
        setOutput(
          new Blob(
            [(await target.save({ useObjectStreams: true })) as BlobPart],
            { type: "application/pdf" },
          ),
        );
        setFilename("images.pdf");
      } else if (tool.id === "pdf-to-images") {
        const source = (renderedDocument = await loadPdfJs(files[0]));
        const zip = new JSZip();
        for (let index = 1; index <= source.numPages; index += 1) {
          const page = await source.getPage(index);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("无法创建页面画布。");
          await page.render({ canvas, canvasContext: context, viewport })
            .promise;
          zip.file(
            `page-${String(index).padStart(3, "0")}.png`,
            await canvasToBlob(canvas, "image/png"),
          );
        }
        setOutput(
          await zip.generateAsync({ type: "blob", compression: "DEFLATE" }),
        );
        setFilename(`${stem(files[0].name)}-images.zip`);
      } else if (tool.id === "pdf-compress") {
        const source = (renderedDocument = await loadPdfJs(files[0]));
        const target = await PDFDocument.create();
        for (let index = 1; index <= source.numPages; index += 1) {
          const page = await source.getPage(index);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("无法创建页面画布。");
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: context, viewport })
            .promise;
          const image = await target.embedJpg(
            new Uint8Array(
              await (
                await canvasToBlob(canvas, "image/jpeg", quality)
              ).arrayBuffer(),
            ),
          );
          const originalSize = page.getViewport({ scale: 1 });
          const outputPage = target.addPage([
            originalSize.width,
            originalSize.height,
          ]);
          outputPage.drawImage(image, {
            x: 0,
            y: 0,
            width: originalSize.width,
            height: originalSize.height,
          });
        }
        setOutput(
          new Blob(
            [(await target.save({ useObjectStreams: true })) as BlobPart],
            { type: "application/pdf" },
          ),
        );
        setFilename(`${stem(files[0].name)}-compressed.pdf`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "PDF 处理失败。");
    } finally {
      await renderedDocument?.loadingTask.destroy().catch(() => {});
      setBusy(false);
    }
  }

  return (
    <ToolFrame
      tool={tool}
      note={
        tool.id === "pdf-compress"
          ? "压缩会将页面重新渲染为图像，适合扫描件；文字层、链接和表单可能丢失。"
          : "文件仅在浏览器内处理，不会上传到 NAS。"
      }
    >
      <div className="split-workspace">
        <div className="control-panel">
          <PdfInput
            files={files}
            multiple={needsMultiple}
            accept={
              imageInput ? "image/png,image/jpeg,image/webp" : "application/pdf"
            }
            onChange={(next) => {
              setFiles(next);
              setOutput(null);
            }}
          />
          {tool.id === "pdf-split" && (
            <>
              <Field label="拆分方式">
                <GlideSelect
                  value={splitMode}
                  onChange={(event) => {
                    setSplitMode(event.target.value as "pages" | "ranges");
                    setOutput(null);
                    setError("");
                  }}
                >
                  <option value="pages">逐页拆分（每页一个文件）</option>
                  <option value="ranges">按页码范围</option>
                </GlideSelect>
              </Field>
              {splitMode === "ranges" && (
                <Field
                  label="页码范围"
                  hint="用逗号分隔多段，例如 1-3,5,8-10。一段直接下载 PDF，多段打包成 ZIP。"
                >
                  <input
                    value={pageRanges}
                    onChange={(event) => {
                      setPageRanges(event.target.value);
                      setOutput(null);
                    }}
                    placeholder="1-3,5,8-10"
                  />
                </Field>
              )}
            </>
          )}
          {tool.id === "pdf-organize" && (
            <>
              <Field
                label="页面顺序"
                hint="留空表示保持原顺序；省略页码即可删除该页。"
              >
                <input
                  value={order}
                  onChange={(event) => setOrder(event.target.value)}
                  placeholder="例如：3,1,2"
                />
              </Field>
              <Field label="统一旋转">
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
          {(tool.id === "pdf-compress" || tool.id === "pdf-to-images") && (
            <Field label={`渲染清晰度 ${scale.toFixed(2)}×`}>
              <input
                type="range"
                min="0.8"
                max="2"
                step="0.05"
                value={scale}
                onChange={(event) => setScale(Number(event.target.value))}
              />
            </Field>
          )}
          {tool.id === "pdf-compress" && (
            <Field label={`JPEG 质量 ${Math.round(quality * 100)}%`}>
              <input
                type="range"
                min="0.35"
                max="0.92"
                step="0.03"
                value={quality}
                onChange={(event) => setQuality(Number(event.target.value))}
              />
            </Field>
          )}
          {error && <Status tone="error">{error}</Status>}
          <button
            className="primary-action"
            disabled={!files.length || busy}
            onClick={run}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <FileText size={17} />
            )}
            {busy ? "正在处理，请勿关闭页面" : "开始处理"}
          </button>
        </div>
        <PdfResult
          blob={output}
          filename={filename}
          label={filename.endsWith(".zip") ? "ZIP 压缩包" : "PDF 文档"}
        />
      </div>
    </ToolFrame>
  );
}

type EditableInvoice = InvoiceRow & { amountText: string };

function isInvoiceSource(file: File) {
  if (isPdfFile(file)) return true;
  return (
    /^image\/(png|jpeg|webp)$/.test(file.type) ||
    /\.(png|jpe?g|webp)$/i.test(file.name)
  );
}

function InvoiceTool({ tool }: { tool: ToolDefinition }) {
  const [files, setFiles] = useState<File[]>([]);
  const [remark, setRemark] = useState(DEFAULT_REMARK);
  const [rows, setRows] = useState<EditableInvoice[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const generation = useRef(0);
  const activeWorker = useRef<Awaited<
    ReturnType<typeof createLocalOcrWorker>
  > | null>(null);

  async function textFromFile(
    file: File,
    requestId: number,
    onProgress: (percent: number) => void,
  ) {
    if (isPdfFile(file)) {
      const text = await pdfPageText(file);
      if (text.replace(/\s+/g, "").length >= 8) return text;
    }
    const source = isPdfFile(file)
      ? await canvasToBlob(await renderPdfFirstPage(file, 2.2), "image/png")
      : file;
    const worker = await createLocalOcrWorker("chi_sim+eng", onProgress);
    if (requestId !== generation.current) {
      await worker.terminate().catch(() => {});
      throw new Error("已取消");
    }
    activeWorker.current = worker;
    try {
      const result = await worker.recognize(source);
      return result.data.text.trim();
    } finally {
      await worker.terminate().catch(() => {});
      if (activeWorker.current === worker) activeWorker.current = null;
    }
  }

  async function extract() {
    if (!files.length) return;
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > 300 * 1024 * 1024) {
      setError("所选文件总计超过 300 MB，请拆分处理。");
      return;
    }
    const requestId = ++generation.current;
    setBusy(true);
    setError("");
    setRows([]);
    setProgress(0);
    try {
      const next: EditableInvoice[] = [];
      for (const [index, file] of files.entries()) {
        if (requestId !== generation.current) return;
        if (!isInvoiceSource(file)) {
          throw new Error(`不支持的文件：${file.name}`);
        }
        setStatus(`正在读取 ${index + 1}/${files.length}：${file.name}`);
        const text = await textFromFile(file, requestId, (percent) => {
          if (requestId === generation.current) setProgress(percent);
        });
        if (requestId !== generation.current) return;
        const row = buildInvoiceRow(file.name, text, remark);
        next.push({
          ...row,
          amountText: (row.amountCents / 100).toFixed(2),
        });
        setProgress(Math.round(((index + 1) / files.length) * 100));
      }
      if (requestId !== generation.current) return;
      setRows(next);
      setStatus(
        next.some((row) => row.amountCents === 0)
          ? "已生成明细。有发票未读到金额，请在表格中核对。"
          : `已读取 ${next.length} 张发票。`,
      );
    } catch (caught) {
      if (requestId === generation.current) {
        setError(caught instanceof Error ? caught.message : "读取发票失败。");
      }
    } finally {
      if (requestId === generation.current) {
        setBusy(false);
        setProgress(0);
      }
    }
  }

  function updateRow(index: number, patch: Partial<EditableInvoice>) {
    setRows((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    );
  }

  function exportRows(): InvoiceRow[] {
    return rows.map((row) => ({
      fileName: row.fileName,
      reason: row.reason,
      amountCents: parseCents(row.amountText) ?? 0,
      year: row.year,
      remark: row.remark,
    }));
  }

  const exported = exportRows();
  const total = formatMoneyFromCents(sumCents(exported));

  return (
    <ToolFrame
      tool={tool}
      note="电子发票优先读取文字层；扫描件会走本地 OCR。文件不会上传 NAS。默认备注可改。"
    >
      <div className="invoice-workspace">
        <div className="control-panel">
          <PdfInput
            files={files}
            multiple
            accept="application/pdf,image/png,image/jpeg,image/webp"
            onChange={(next) => {
              generation.current += 1;
              void activeWorker.current?.terminate();
              activeWorker.current = null;
              setFiles(next);
              setRows([]);
              setError("");
              setStatus("");
              setBusy(false);
            }}
          />
          <Field label="备注（发票抬头）" hint="会写入每一行，可在表格中再改。">
            <input
              value={remark}
              onChange={(event) => setRemark(event.target.value)}
            />
          </Field>
          {busy && (
            <div className="progress-block">
              <div>
                <span>{status || "正在读取"}</span>
                <strong>{progress}%</strong>
              </div>
              <i>
                <b style={{ width: `${progress}%` }} />
              </i>
            </div>
          )}
          {error && <Status tone="error">{error}</Status>}
          {status && !busy && <Status tone="success">{status}</Status>}
          <div className="action-row">
            <button
              className="primary-action"
              disabled={!files.length || busy}
              onClick={() => void extract()}
            >
              {busy ? (
                <LoaderCircle className="spin" size={17} />
              ) : (
                <Table2 size={17} />
              )}
              {busy ? "正在读取" : "读取发票"}
            </button>
            {busy && (
              <button
                className="secondary-action"
                onClick={() => {
                  generation.current += 1;
                  void activeWorker.current?.terminate();
                  activeWorker.current = null;
                  setBusy(false);
                  setStatus("");
                }}
              >
                取消
              </button>
            )}
          </div>
        </div>
        <div className="result-panel">
          <div className="result-panel__head">
            <span>报销明细</span>
            <small>
              {rows.length ? `${rows.length} 张 · 合计 ${total}` : "等待读取"}
            </small>
          </div>
          {rows.length ? (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>序号</th>
                    <th>文件</th>
                    <th>事由</th>
                    <th>金额</th>
                    <th>年份</th>
                    <th>备注</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr
                      key={`${fileIdentity(files[index] || files[0])}-${index}`}
                    >
                      <td>{index + 1}</td>
                      <td>{row.fileName}</td>
                      <td>
                        <GlideSelect
                          compact
                          aria-label={`${row.fileName} 事由`}
                          value={row.reason}
                          onChange={(event) =>
                            updateRow(index, { reason: event.target.value })
                          }
                        >
                          {REASON_OPTIONS.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                          {!(REASON_OPTIONS as readonly string[]).includes(
                            row.reason,
                          ) && <option value={row.reason}>{row.reason}</option>}
                        </GlideSelect>
                      </td>
                      <td>
                        <input
                          aria-label={`${row.fileName} 金额`}
                          value={row.amountText}
                          onChange={(event) =>
                            updateRow(index, { amountText: event.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.fileName} 年份`}
                          value={row.year}
                          onChange={(event) =>
                            updateRow(index, { year: event.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`${row.fileName} 备注`}
                          value={row.remark}
                          onChange={(event) =>
                            updateRow(index, { remark: event.target.value })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-result">
              <FileText size={28} />
              识别结果会显示在这里，可继续修改后再导出
            </div>
          )}
          <div className="action-row">
            <button
              className="primary-action"
              disabled={!rows.length || busy}
              onClick={() =>
                downloadBlob(
                  new Blob([invoiceCsv(exported)], {
                    type: "text/csv;charset=utf-8",
                  }),
                  "报销明细.csv",
                )
              }
            >
              <Download size={17} />
              下载 CSV
            </button>
            <button
              className="secondary-action"
              disabled={!rows.length || busy}
              onClick={async () => {
                const bytes = await invoiceXlsx(exported);
                downloadBlob(
                  new Blob([bytes as BlobPart], {
                    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  }),
                  "报销明细.xlsx",
                );
              }}
            >
              <Download size={17} />
              下载 Excel
            </button>
          </div>
        </div>
      </div>
    </ToolFrame>
  );
}

export default function PdfTools({ tool }: { tool: ToolDefinition }) {
  if (tool.id === "pdf-watermark") return <PdfWatermarkTool tool={tool} />;
  if (tool.id === "pdf-invoice") return <InvoiceTool tool={tool} />;
  return <GenericPdfTool tool={tool} />;
}
