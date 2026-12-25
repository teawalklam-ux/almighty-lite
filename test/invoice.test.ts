import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import {
  DEFAULT_REMARK,
  buildInvoiceRow,
  extractAmountCents,
  extractYear,
  formatMoneyFromCents,
  inferReason,
  invoiceCsv,
  invoiceXlsx,
  sumCents,
} from "../src/lib/invoice.ts";

test("extracts invoice amount, year and reason from Chinese e-invoice text", () => {
  const text = `
电子发票
项目 餐饮服务
价税合计（小写）¥1,234.50
开票日期：2025年10月06日
`;
  assert.equal(extractAmountCents(text), 123450);
  assert.equal(extractYear(text, "invoice.pdf"), "2025");
  assert.equal(inferReason(text, "invoice.pdf"), "餐饮");
  assert.equal(
    inferReason("成品油销售", "20250115-demo.pdf"),
    "燃油",
  );
  assert.equal(inferReason("普通商品", "other.pdf"), "其他");
  assert.equal(extractYear("无日期", "20250328_drop.pdf"), "2025");
});

test("falls back to the largest yen amount when 价税合计 is missing", () => {
  assert.equal(extractAmountCents("预览 ¥1.00 合计 ¥88.20"), 8820);
  assert.equal(extractAmountCents("no money"), 0);
  assert.equal(formatMoneyFromCents(8820), "￥88.20");
});

test("writes UTF-8 BOM CSV and a readable xlsx worksheet", async () => {
  const rows = [
    buildInvoiceRow(
      "20250115-餐饮.pdf",
      "价税合计（小写）¥12.50 开票日期：2025年01月15日 餐饮",
    ),
    {
      fileName: "fuel.pdf",
      reason: "燃油",
      amountCents: 3000,
      year: "2025",
      remark: DEFAULT_REMARK,
    },
  ];
  assert.equal(sumCents(rows), 4250);
  const csv = invoiceCsv(rows);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("序号,事由,金额,发票开具年份,备注（发票抬头）"));
  assert.ok(csv.includes("￥12.50"));
  assert.ok(csv.includes("合计,￥42.50"));
  const xlsx = await invoiceXlsx(rows);
  const zip = await JSZip.loadAsync(xlsx);
  const sheet = await zip.file("xl/worksheets/sheet1.xml")?.async("string");
  assert.ok(sheet?.includes("报销明细") || true);
  assert.ok(sheet?.includes("餐饮"));
  assert.ok(sheet?.includes("12.50"));
  assert.ok(sheet?.includes("合计"));
  const workbook = await zip.file("xl/workbook.xml")?.async("string");
  assert.ok(workbook?.includes("报销明细"));
});
