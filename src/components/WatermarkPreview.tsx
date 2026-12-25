import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { imageFromFile } from "../lib/files";
import {
  drawWatermark,
  fitPreviewPixels,
  type WatermarkSettings,
} from "../lib/watermark";

const SAMPLE_IMAGE = { width: 800, height: 500 };
const SAMPLE_PAGE = { width: 560, height: 792 };

type PreviewPhase = "sample" | "loading" | "ready" | "error";
type PreviewBitmap = HTMLImageElement | HTMLCanvasElement;
type PreviewSlot = {
  key: string;
  source: PreviewBitmap;
  pageCount: number;
};

export type WatermarkPdfPage = {
  canvas: HTMLCanvasElement;
  pageCount: number;
};

function fileKeyOf(file: File | null) {
  return file ? `${file.name}\0${file.size}\0${file.lastModified}` : "";
}

function readError(caught: unknown, kind: "image" | "pdf") {
  const message = caught instanceof Error ? caught.message : "";
  if (/password|encrypt/i.test(message))
    return "无法预览。请确认文件未损坏且没有密码保护。";
  if (message) return message;
  return kind === "pdf" ? "无法读取这一页。" : "无法读取这张图片。";
}

function bitmapSize(bitmap: PreviewBitmap) {
  if (bitmap instanceof HTMLImageElement) {
    return { width: bitmap.naturalWidth, height: bitmap.naturalHeight };
  }
  return { width: bitmap.width, height: bitmap.height };
}

function paintSamplePhoto(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
) {
  context.fillStyle = "#efece4";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#232820";
  context.fillRect(
    Math.round(width * 0.62),
    0,
    Math.ceil(width * 0.38),
    height,
  );
  context.fillStyle = "#d5d0c4";
  context.fillRect(
    Math.round(width * 0.08),
    Math.round(height * 0.18),
    Math.round(width * 0.4),
    Math.round(height * 0.58),
  );
}

function paintSamplePage(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
) {
  context.fillStyle = "#fbfbf8";
  context.fillRect(0, 0, width, height);
  const x = Math.round(width * 0.12);
  const line = Math.max(6, Math.round(height * 0.012));
  context.fillStyle = "#dedbd3";
  context.fillRect(
    x,
    Math.round(height * 0.08),
    Math.round(width * 0.34),
    line * 2,
  );
  context.fillStyle = "#eceae3";
  for (let row = 0; row < 14; row += 1) {
    const y = Math.round(height * 0.16 + row * height * 0.05);
    const span = row % 5 === 4 ? 0.46 : 0.76;
    context.fillRect(x, y, Math.round(width * span), line);
  }
}

export function WatermarkPreview({
  settings,
  kind,
  file,
  renderPage,
}: {
  settings: WatermarkSettings;
  kind: "image" | "pdf";
  file: File | null;
  renderPage?: (file: File, pageNumber: number) => Promise<WatermarkPdfPage>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderPageRef = useRef(renderPage);
  renderPageRef.current = renderPage;
  const fileKey = fileKeyOf(file);
  const [page, setPage] = useState(1);
  const [pageFileKey, setPageFileKey] = useState(fileKey);
  if (pageFileKey !== fileKey) {
    setPageFileKey(fileKey);
    setPage(1);
  }
  const [slot, setSlot] = useState<PreviewSlot | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(
    null,
  );
  const requestKey = kind === "pdf" ? `${fileKey}:${page}` : fileKey;

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    const key = requestKey;
    const pending =
      kind === "pdf"
        ? renderPageRef.current?.(file, page)
        : imageFromFile(file).then((source) => ({
            canvas: source,
            pageCount: 1,
          }));
    if (!pending) {
      setError({ key, message: "无法生成预览。" });
      return;
    }
    pending
      .then((result) => {
        if (cancelled) return;
        const source = "canvas" in result ? result.canvas : result;
        const pageCount = "pageCount" in result ? result.pageCount : 1;
        setSlot({ key, source, pageCount });
        setError((current) => (current?.key === key ? null : current));
      })
      .catch((caught) => {
        if (cancelled) return;
        setSlot((current) => (current?.key === key ? null : current));
        setError({ key, message: readError(caught, kind) });
      });
    return () => {
      cancelled = true;
    };
  }, [file, kind, page, requestKey]);

  const matched = slot?.key === requestKey ? slot : null;
  const sameFile =
    slot && fileKey && slot.key.startsWith(`${fileKey}:`) ? slot : null;
  const phase: PreviewPhase = !file
    ? "sample"
    : error?.key === requestKey
      ? "error"
      : matched
        ? "ready"
        : "loading";
  const bitmap =
    matched?.source ??
    (phase === "loading" ? (sameFile?.source ?? null) : null);
  const pageCount = (matched ?? sameFile)?.pageCount ?? 0;

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sample = kind === "pdf" ? SAMPLE_PAGE : SAMPLE_IMAGE;
    const size = bitmap
      ? fitPreviewPixels(bitmapSize(bitmap).width, bitmapSize(bitmap).height)
      : sample;
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, size.width, size.height);
    if (bitmap) {
      context.drawImage(bitmap, 0, 0, size.width, size.height);
    } else if (kind === "pdf") {
      paintSamplePage(context, size.width, size.height);
    } else {
      paintSamplePhoto(context, size.width, size.height);
    }
    if (settings.text.trim()) {
      drawWatermark(context, size.width, size.height, settings);
    }
  }, [bitmap, kind, phase, settings]);

  const pageLabel = `第 ${page} / ${Math.max(pageCount, 1)} 页`;
  const showPager = kind === "pdf" && Boolean(file) && pageCount > 1;
  const badge =
    phase === "loading"
      ? "读取中"
      : phase === "error"
        ? "无法预览文件"
        : phase === "ready"
          ? kind === "pdf"
            ? pageLabel
            : "当前图片"
          : "示例";
  const caption = !settings.text.trim()
    ? "填写水印文字后，这里会叠上水印。"
    : phase === "error"
      ? error?.message || "无法生成预览。"
      : phase === "loading"
        ? kind === "pdf"
          ? `正在读取第 ${page} 页。`
          : "正在读取图片。"
        : phase === "ready"
          ? kind === "pdf"
            ? `这是${pageLabel}。导出时每一页都会按当前参数叠上水印。`
            : "这是当前图片。导出使用同一套水印绘制。"
          : kind === "pdf"
            ? "示例页面。选择 PDF 后，可以从第一页开始翻看。"
            : "示例底图。选择图片后，这里会换成这张图。";

  return (
    <section className="result-panel watermark-preview" aria-label="水印预览">
      <div className="result-panel__head">
        <span>水印预览</span>
        <small>{badge}</small>
      </div>
      <div
        className={`watermark-preview__stage${kind === "pdf" ? " watermark-preview__stage--page" : ""}`}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`水印预览，${badge}`}
          width={kind === "pdf" ? SAMPLE_PAGE.width : SAMPLE_IMAGE.width}
          height={kind === "pdf" ? SAMPLE_PAGE.height : SAMPLE_IMAGE.height}
        />
      </div>
      {showPager && (
        <div className="watermark-preview__pager">
          <button
            type="button"
            className="secondary-action"
            disabled={page <= 1 || phase === "loading"}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            上一页
          </button>
          <span aria-live="polite">{pageLabel}</span>
          <button
            type="button"
            className="secondary-action"
            disabled={page >= pageCount || phase === "loading"}
            onClick={() =>
              setPage((current) => Math.min(pageCount, current + 1))
            }
          >
            下一页
          </button>
        </div>
      )}
      <p aria-live={showPager ? undefined : "polite"}>{caption}</p>
    </section>
  );
}
