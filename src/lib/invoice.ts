import JSZip from "jszip";

export const DEFAULT_REMARK = "一探疆来";
export const INVOICE_HEADER = [
  "序号",
  "事由",
  "金额",
  "发票开具年份",
  "备注（发票抬头）",
] as const;

export const REASON_OPTIONS = [
  "燃油",
  "餐饮",
  "住宿",
  "交通",
  "旅游服务",
  "代订附加产品",
  "办公用品",
  "其他",
] as const;

export const REASON_RULES: [string, string[]][] = [
  ["燃油", ["燃油", "成品油", "汽油", "柴油", "油费", "加油"]],
  ["餐饮", ["餐饮", "餐费", "餐饮服务", "饭店", "餐厅", "渔村", "咖啡"]],
  ["住宿", ["住宿", "酒店", "宾馆", "旅馆", "民宿"]],
  [
    "交通",
    [
      "交通",
      "客运",
      "出租",
      "网约车",
      "滴滴",
      "通行费",
      "停车",
      "高铁",
      "铁路",
      "航空",
      "机票",
      "地铁",
    ],
  ],
  ["旅游服务", ["旅游", "旅行", "景区", "门票"]],
  ["代订附加产品", ["代订", "附加产品"]],
  ["办公用品", ["办公用品", "文具", "耗材", "打印", "复印"]],
];

export type InvoiceRow = {
  fileName: string;
  reason: string;
  amountCents: number;
  year: string;
  remark: string;
};

export function parseCents(value: string) {
  const amount = Number(value.replace(/,/g, ""));
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

export function formatMoneyFromCents(cents: number) {
  return `￥${(cents / 100).toFixed(2)}`;
}

export function extractAmountCents(text: string) {
  const compact = text.replace(/\s+/g, "");
  const patterns = [
    /价税合计.*?[（(]小写[）)].*?[¥￥]([0-9][0-9,]*(?:\.[0-9]{1,2})?)/s,
    /[（(]小写[）)].*?[¥￥]([0-9][0-9,]*(?:\.[0-9]{1,2})?)/s,
    /价税合计.*?[¥￥]([0-9][0-9,]*(?:\.[0-9]{1,2})?)/s,
  ];
  for (const pattern of patterns) {
    const match = compact.match(pattern);
    const cents = match?.[1] ? parseCents(match[1]) : null;
    if (cents !== null) return cents;
  }
  let max = 0;
  let found = false;
  const yen = /[¥￥]\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/g;
  for (const match of text.matchAll(yen)) {
    const cents = parseCents(match[1] || "");
    if (cents === null) continue;
    found = true;
    if (cents > max) max = cents;
  }
  return found ? max : 0;
}

export function extractYear(text: string, fileName: string) {
  const date = text.match(/开票日期\s*[:：]?\s*(20\d{2})\s*[-/年.]/);
  if (date?.[1]) return date[1];
  const written = text.match(/(?<!\d)(20\d{2})\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日/);
  if (written?.[1]) return written[1];
  const compact = fileName.match(/(20\d{2})[01]\d[0-3]\d/);
  if (compact?.[1]) return compact[1];
  const year = fileName.match(/(20\d{2})/);
  return year?.[1] || "";
}

export function inferReason(text: string, fileName: string) {
  const haystack = `${fileName}\n${text}`;
  for (const [reason, keywords] of REASON_RULES) {
    if (keywords.some((keyword) => haystack.includes(keyword))) return reason;
  }
  return "其他";
}

export function buildInvoiceRow(
  fileName: string,
  text: string,
  remark = DEFAULT_REMARK,
): InvoiceRow {
  return {
    fileName,
    reason: inferReason(text, fileName),
    amountCents: extractAmountCents(text),
    year: extractYear(text, fileName),
    remark,
  };
}

export function sumCents(rows: InvoiceRow[]) {
  return rows.reduce((total, row) => total + row.amountCents, 0);
}

function csvCell(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function invoiceCsv(rows: InvoiceRow[]) {
  const total = sumCents(rows);
  const lines = [
    INVOICE_HEADER.join(","),
    ...rows.map((row, index) =>
      [
        String(index + 1),
        csvCell(row.reason),
        csvCell(formatMoneyFromCents(row.amountCents)),
        csvCell(row.year),
        csvCell(row.remark),
      ].join(","),
    ),
    ["", "合计", csvCell(formatMoneyFromCents(total)), "", ""].join(","),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function xmlEscape(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function inlineCell(ref: string, value: string) {
  return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`;
}

function numberCell(ref: string, cents: number) {
  return `<c r="${ref}" s="1"><v>${(cents / 100).toFixed(2)}</v></c>`;
}

function columnLetter(index: number) {
  return String.fromCharCode(64 + index);
}

export async function invoiceXlsx(rows: InvoiceRow[]) {
  const total = sumCents(rows);
  const lastRow = rows.length + 2;
  const header = INVOICE_HEADER.map(
    (title, index) => inlineCell(`${columnLetter(index + 1)}1`, title),
  ).join("");
  const body = rows
    .map((row, index) => {
      const r = index + 2;
      return `<row r="${r}">${inlineCell(`A${r}`, String(index + 1))}${inlineCell(`B${r}`, row.reason)}${numberCell(`C${r}`, row.amountCents)}${inlineCell(`D${r}`, row.year)}${inlineCell(`E${r}`, row.remark)}</row>`;
    })
    .join("");
  const totalRow = `<row r="${lastRow}">${inlineCell(`A${lastRow}`, "")}${inlineCell(`B${lastRow}`, "合计")}${numberCell(`C${lastRow}`, total)}${inlineCell(`D${lastRow}`, "")}${inlineCell(`E${lastRow}`, "")}</row>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">${header}</row>${body}${totalRow}</sheetData></worksheet>`;
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="报销明细" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file(
    "xl/styles.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;￥&quot;#,##0.00"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  );
  zip.file("xl/worksheets/sheet1.xml", sheet);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
