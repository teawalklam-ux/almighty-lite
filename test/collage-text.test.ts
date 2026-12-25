import test from "node:test";
import assert from "node:assert/strict";
import { loadPdfDocument } from "../src/lib/pdf-page.ts";

const MARKER = "金额242.36";
const ROTATED = "监制";

function utf16beLiteral(text: string) {
  let literal = "(";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    for (const byte of [(code >> 8) & 0xff, code & 0xff]) {
      if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
        literal += `\\${String.fromCharCode(byte)}`;
      } else if (byte < 32 || byte > 126) {
        literal += `\\${byte.toString(8).padStart(3, "0")}`;
      } else {
        literal += String.fromCharCode(byte);
      }
    }
  }
  return `${literal})`;
}

function buildPdf(objects: string[]) {
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let index = 1; index <= objects.length; index += 1) {
    body += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body);
}

function syntheticInvoicePdf() {
  const content = `BT
/F1 18 Tf
0 0 0 rg
1 0 0 1 36 120 Tm
${utf16beLiteral(MARKER)} Tj
0.8660254 0.5 -0.5 0.8660254 48 72 Tm
${utf16beLiteral(ROTATED)} Tj
/F2 14 Tf
1 0 0 1 36 36 Tm
(EDGE-TEXT-888) Tj
ET`;
  return buildPdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 180]
      /Contents 4 0 R
      /Resources << /Font << /F1 5 0 R /F2 7 0 R >> >> >>`,
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
  ]);
}

async function pageText(
  data: Uint8Array,
  options: Record<string, unknown> = {},
) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
    import.meta.url,
  ).href;
  const task = pdfjs.getDocument({
    data,
    verbosity: 0,
    ...options,
  });
  const pdf = await task.promise;
  try {
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    return content.items.map((item) => ("str" in item ? item.str : "")).join("");
  } finally {
    await task.destroy();
  }
}

test("two-up rasterizing keeps non-embedded invoice text", async () => {
  const bytes = syntheticInvoicePdf();
  const bare = await pageText(Uint8Array.from(bytes));
  assert.equal(bare.includes(MARKER), false);
  assert.equal(bare.includes(ROTATED), false);

  const file = new File([bytes], "synthetic-invoice.pdf", {
    type: "application/pdf",
  });
  const pdf = await loadPdfDocument(file);
  try {
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join("");
    assert.ok(text.includes(MARKER), text);
    assert.ok(text.includes(ROTATED), text);
    assert.ok(text.includes("EDGE-TEXT-888"), text);
  } finally {
    await pdf.loadingTask.destroy();
  }
});
