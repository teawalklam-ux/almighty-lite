export async function createLocalOcrWorker(
  language: string,
  onProgress?: (percent: number) => void,
) {
  const { createWorker } = await import("tesseract.js");
  const localLanguage = await fetch(
    `/models/ocr/${language.includes("chi_sim") ? "chi_sim" : "eng"}.traineddata.gz`,
    { method: "HEAD" },
  )
    .then((response) => response.ok)
    .catch(() => false);
  return createWorker(language, undefined, {
    workerPath: "/vendor/tesseract/worker.min.js",
    corePath: "/vendor/tesseract/core",
    langPath:
      import.meta.env.VITE_OCR_LANG_URL ||
      (localLanguage
        ? "/models/ocr"
        : "https://tessdata.projectnaptha.com/4.0.0"),
    logger: (message) => {
      if (typeof message.progress === "number") {
        onProgress?.(Math.round(message.progress * 100));
      }
    },
  });
}
