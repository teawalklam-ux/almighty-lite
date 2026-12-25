type PdfjsModule = typeof import("pdfjs-dist");

export type PdfjsReadOptions = {
  cMapUrl: string;
  cMapPacked: true;
  standardFontDataUrl: string;
  useSystemFonts: true;
  useWorkerFetch?: false;
};

function withSlash(path: string) {
  return path.endsWith("/") ? path : `${path}/`;
}

/**
 * 电子发票的金额、名称等文字常用未嵌入的 STSong-Light / Courier。
 * 不提供 CMap 和标准字体时，pdf.js 画不出这些字形，两联拼版就会缺字。
 */
export function pdfjsReadOptions(): PdfjsReadOptions {
  if (typeof document === "undefined") {
    let root = decodeURIComponent(
      new URL("../../node_modules/pdfjs-dist/", import.meta.url).pathname,
    );
    if (/^\/[A-Za-z]:\//.test(root)) root = root.slice(1);
    return {
      cMapUrl: withSlash(`${root}cmaps`),
      cMapPacked: true,
      standardFontDataUrl: withSlash(`${root}standard_fonts`),
      useSystemFonts: true,
      useWorkerFetch: false,
    };
  }
  const base = withSlash(import.meta.env.BASE_URL || "/");
  return {
    cMapUrl: `${base}vendor/pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}vendor/pdfjs/standard_fonts/`,
    useSystemFonts: true,
  };
}

async function pdfjs(): Promise<PdfjsModule> {
  const lib = await import("pdfjs-dist");
  if (typeof document === "undefined") {
    lib.GlobalWorkerOptions.workerSrc = new URL(
      "../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).href;
  } else {
    const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    lib.GlobalWorkerOptions.workerSrc = worker.default;
  }
  return lib;
}

export async function loadPdfDocument(file: File) {
  const lib = await pdfjs();
  return lib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    ...pdfjsReadOptions(),
  }).promise;
}

export async function pdfPageText(file: File) {
  const pdf = await loadPdfDocument(file);
  try {
    const parts: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      parts.push(
        content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
      );
    }
    return parts.join("\n");
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

type PdfDocument = Awaited<ReturnType<typeof loadPdfDocument>>;

export type PdfPreviewSession = {
  pageCount: number;
  render(
    pageNumber?: number,
    scale?: number,
    maxEdge?: number,
  ): Promise<HTMLCanvasElement>;
  close(): Promise<void>;
};

function fittedPdfScale(
  width: number,
  height: number,
  scale: number,
  maxEdge?: number,
) {
  const longest = Math.max(width, height);
  const fitted =
    typeof maxEdge === "number" &&
    Number.isFinite(maxEdge) &&
    maxEdge > 0 &&
    longest > 0
      ? Math.min(scale, maxEdge / longest)
      : scale;
  return Math.max(fitted, 0.1);
}

async function paintPdfPage(
  pdf: PdfDocument,
  pageNumber: number,
  scale: number,
  maxEdge?: number,
) {
  const safePage = Math.min(
    Math.max(1, Math.trunc(pageNumber) || 1),
    pdf.numPages,
  );
  const page = await pdf.getPage(safePage);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: fittedPdfScale(base.width, base.height, scale, maxEdge),
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法渲染 PDF 页面。");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  // 传入已有 context 时必须把 canvas 设为 null，否则 pdf.js 会按另一套属性重取 context。
  await page.render({ canvas: null, canvasContext: context, viewport }).promise;
  return canvas;
}

export async function openPdfPreview(file: File): Promise<PdfPreviewSession> {
  const pdf = await loadPdfDocument(file);
  return {
    pageCount: pdf.numPages,
    render(pageNumber = 1, scale = 3, maxEdge?: number) {
      return paintPdfPage(pdf, pageNumber, scale, maxEdge);
    },
    close() {
      return pdf.loadingTask.destroy().catch(() => {});
    },
  };
}

export async function renderPdfFirstPage(
  file: File,
  scale = 3,
  maxEdge?: number,
) {
  const pdf = await loadPdfDocument(file);
  try {
    return await paintPdfPage(pdf, 1, scale, maxEdge);
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

export function isPdfFile(file: File) {
  return (
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
  );
}
