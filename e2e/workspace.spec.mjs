import { test, expect } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

function testImage() {
  const image = new PNG({ width: 240, height: 160 });
  for (let i = 0; i < image.data.length; i += 4) {
    image.data[i] = 200;
    image.data[i + 1] = 100;
    image.data[i + 2] = 20;
    image.data[i + 3] = 255;
  }
  return {
    name: "sample.png",
    mimeType: "image/png",
    buffer: PNG.sync.write(image),
  };
}
async function testPdf(pages = 3) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const page = pdf.addPage([240, 320]);
    page.drawText(`Page ${i + 1}`, { x: 30, y: 250 });
  }
  return {
    name: "sample.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await pdf.save()),
  };
}
async function pickOption(page, label, option) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
async function previewInk(page) {
  return page.locator(".watermark-preview canvas").evaluate((node) => {
    const canvas = /** @type {HTMLCanvasElement} */ (node);
    const context = canvas.getContext("2d");
    if (!context || canvas.width < 2 || canvas.height < 2) return 0;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let hash = 0;
    for (let index = 0; index < data.length; index += 16) {
      hash =
        (hash + data[index] * 3 + data[index + 1] * 5 + data[index + 2] * 7) %
        1_000_000_007;
    }
    return hash;
  });
}
async function download(page, label = "下载结果") {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: label, exact: true }).click();
  const file = await pending;
  return readFile(await file.path());
}

test("desktop navigation, deep links, themes and favorites", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const headline = page.getByRole("heading", { level: 1 });
  await expect(headline).toHaveText(/把日常工具\s*收进一处/);
  await expect(headline).not.toContainText("，");
  await expect(headline).not.toContainText("。");
  await expect(page.locator("body")).not.toContainText("无需上传到第三方服务");
  await expect(page.locator("body")).not.toContainText(
    "收藏与最近使用保存在当前浏览器",
  );
  const themeButton = page.getByRole("button", { name: "切换浅色主题" });
  await expect(
    themeButton.locator(".theme-button-current .lucide-sun"),
  ).toBeVisible();
  await expect(
    themeButton.locator(".theme-button-next .lucide-moon"),
  ).toHaveCount(1);
  await page.screenshot({
    path: "artifacts/workspace-dark.png",
    fullPage: true,
  });
  await themeButton.hover();
  await expect
    .poll(async () =>
      themeButton.locator(".theme-button-current").evaluate((element) => {
        const matrix = new DOMMatrixReadOnly(
          getComputedStyle(element).transform,
        );
        return matrix.m42;
      }),
    )
    .toBeLessThan(-20);
  await themeButton.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.screenshot({
    path: "artifacts/workspace-light.png",
    fullPage: true,
  });
  await page.getByRole("textbox", { name: "搜索工具" }).fill("二维码");
  await page.locator(".search-results a").click();
  await expect(page).toHaveURL(/\/tools\/text\/qr/);
  await page.reload();
  await expect(page.getByRole("heading", { name: "二维码生成" })).toBeVisible();
  await page.goto("/category/image");
  await page
    .getByRole("button", { name: "收藏 图片文字识别", exact: true })
    .click();
  await page.goto("/");
  await expect(page.locator(".sidebar-shortcuts")).toContainText(
    "图片文字识别",
  );
  await expect(page.getByRole("heading", { name: "快速继续" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(
    "收藏与最近使用保存在当前浏览器",
  );
  expect(errors).toEqual([]);
});

test("image and PDF watermarks produce real files that differ from the source", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "搜索工具" }).fill("水印");
  await expect(page.locator(".search-results")).toContainText("图像水印");
  await expect(page.locator(".search-results")).toContainText("PDF 水印");

  const originalImage = testImage();
  await page.goto("/tools/image/watermark");
  await expect(page.getByRole("img", { name: "水印预览，示例" })).toBeVisible();
  await expect.poll(() => previewInk(page)).toBeGreaterThan(0);
  const imagePreview = await previewInk(page);
  await page.locator("input[type=file]").setInputFiles(originalImage);
  await page.getByLabel("水印文字").fill("拾光水印");
  await expect.poll(() => previewInk(page)).not.toBe(imagePreview);
  await expect(
    page.getByRole("img", { name: "水印预览，当前图片" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "开始处理", exact: true }).click();
  await expect(page.getByAltText("处理结果预览")).toBeVisible();
  const watermarked = PNG.sync.read(await download(page));
  expect([watermarked.width, watermarked.height]).toEqual([240, 160]);
  expect(
    Buffer.compare(watermarked.data, PNG.sync.read(originalImage.buffer).data),
  ).not.toBe(0);

  const input = await testPdf(2);
  await page.goto("/tools/pdf/watermark");
  await expect(page.getByRole("img", { name: "水印预览，示例" })).toBeVisible();
  await expect.poll(() => previewInk(page)).toBeGreaterThan(0);
  const pdfPreview = await previewInk(page);
  await page.locator("input[type=file]").setInputFiles(input);
  await page.getByLabel("水印文字").fill("拾光水印");
  await expect.poll(() => previewInk(page)).not.toBe(pdfPreview);
  await expect(
    page.getByRole("img", { name: "水印预览，第 1 / 2 页" }),
  ).toBeVisible();
  const firstPdfPage = await previewInk(page);
  await page.getByRole("button", { name: "下一页", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "水印预览，第 2 / 2 页" }),
  ).toBeVisible();
  await expect.poll(() => previewInk(page)).not.toBe(firstPdfPage);
  await page.getByRole("button", { name: "上一页", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "水印预览，第 1 / 2 页" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "开始处理", exact: true }).click();
  const result = await download(page);
  const pdf = await PDFDocument.load(result);
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getPage(0).getSize()).toEqual({ width: 240, height: 320 });
  expect(Buffer.compare(result, input.buffer)).not.toBe(0);
});

test("QR PNG decodes to exact Chinese input; SVG downloadable", async ({
  page,
}) => {
  await page.goto("/tools/text/qr");
  const content = "拾光工作台 https://example.com/?q=中文";
  await page.getByLabel("文本、链接或编码内容").fill(content);
  await expect(page.getByAltText("生成的二维码预览")).toBeVisible();
  await expect
    .poll(async () => {
      const src = await page
        .getByAltText("生成的二维码预览")
        .getAttribute("src");
      const png = PNG.sync.read(Buffer.from(src.split(",")[1], "base64"));
      return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
    })
    .toBe(content);
  const svg = await download(page, "下载 SVG");
  expect(svg.toString()).toContain("<svg");
});

test("Chinese Base64 round trip and text deduplication", async ({ page }) => {
  await page.goto("/tools/text/base64");
  await page.getByLabel("输入内容").fill("你好，拾光 🌿");
  await page.getByRole("button", { name: "编码", exact: true }).click();
  const encoded = await page.locator("textarea[readonly]").inputValue();
  expect(encoded).toBe(Buffer.from("你好，拾光 🌿").toString("base64"));
  await page.getByLabel("输入内容").fill(encoded);
  await page.getByRole("button", { name: "解码", exact: true }).click();
  await expect(page.locator("textarea[readonly]")).toHaveValue("你好，拾光 🌿");
  await page.goto("/tools/text/clean");
  await page.getByLabel("原始文本").fill(" A \n\nB\nA\n B ");
  await expect(page.locator("textarea[readonly]")).toHaveValue("A\nB");
});

test("image resize respects original ratio and produces real PNG", async ({
  page,
}) => {
  await page.goto("/tools/image/resize");
  await page.locator("input[type=file]").setInputFiles(testImage());
  await expect(page.getByLabel("宽度", { exact: true })).toHaveValue("240");
  await page.getByLabel("宽度", { exact: true }).fill("120");
  await expect(page.getByLabel("高度", { exact: true })).toHaveValue("80");
  await pickOption(page, "输出格式", "PNG");
  await page.getByRole("button", { name: "开始处理" }).click();
  const result = PNG.sync.read(await download(page));
  expect([result.width, result.height]).toEqual([120, 80]);
});

test("PDF merge, split, organize and image conversions produce valid files", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.crypto, "randomUUID", {
      configurable: true,
      writable: true,
      value: undefined,
    });
  });
  const input = await testPdf();
  await page.goto("/tools/pdf/merge");
  await page
    .locator("input[type=file]")
    .setInputFiles([input, { ...input, name: "second.pdf" }]);
  await expect(page.getByRole("heading", { name: "合并 PDF" })).toBeVisible();
  await expect(page.getByText("second.pdf")).toBeVisible();
  await page.getByRole("button", { name: "开始处理" }).click();
  expect((await PDFDocument.load(await download(page))).getPageCount()).toBe(6);
  await page.goto("/tools/pdf/split");
  await page.locator("input[type=file]").setInputFiles(input);
  await page.getByRole("button", { name: "开始处理" }).click();
  const zip = await JSZip.loadAsync(await download(page));
  expect(Object.keys(zip.files)).toHaveLength(3);
  expect(
    (
      await PDFDocument.load(
        await zip.files["page-001.pdf"].async("uint8array"),
      )
    ).getPageCount(),
  ).toBe(1);
  await pickOption(page, "拆分方式", "按页码范围");
  await page.getByLabel("页码范围").fill("1-2,3");
  await page.getByRole("button", { name: "开始处理" }).click();
  const ranged = await JSZip.loadAsync(await download(page));
  expect(Object.keys(ranged.files).sort()).toEqual([
    "pages-001-002.pdf",
    "pages-003.pdf",
  ]);
  expect(
    (
      await PDFDocument.load(
        await ranged.files["pages-001-002.pdf"].async("uint8array"),
      )
    ).getPageCount(),
  ).toBe(2);
  expect(
    (
      await PDFDocument.load(
        await ranged.files["pages-003.pdf"].async("uint8array"),
      )
    ).getPageCount(),
  ).toBe(1);
  await page.getByLabel("页码范围").fill("2-3");
  await page.getByRole("button", { name: "开始处理" }).click();
  expect((await PDFDocument.load(await download(page))).getPageCount()).toBe(2);
  await page.goto("/tools/pdf/organize");
  await page.locator("input[type=file]").setInputFiles(input);
  await page.getByLabel("页面顺序").fill("3,1");
  await pickOption(page, "统一旋转", "顺时针 90°");
  await page.getByRole("button", { name: "开始处理" }).click();
  const organized = await PDFDocument.load(await download(page));
  expect(organized.getPageCount()).toBe(2);
  expect(organized.getPage(0).getRotation().angle).toBe(90);
  await page.goto("/tools/pdf/from-images");
  await page.locator("input[type=file]").setInputFiles(testImage());
  await expect(page.getByRole("heading", { name: "图片转 PDF" })).toBeVisible();
  await page.getByRole("button", { name: "开始处理" }).click();
  expect((await PDFDocument.load(await download(page))).getPageCount()).toBe(1);
});

test("PDF render and compression preserve page dimensions", async ({
  page,
}) => {
  const input = await testPdf(1);
  await page.goto("/tools/pdf/to-images");
  await page.locator("input[type=file]").setInputFiles(input);
  await page.getByRole("button", { name: "开始处理" }).click();
  const zip = await JSZip.loadAsync(await download(page));
  const png = PNG.sync.read(
    await zip.files["page-001.png"].async("nodebuffer"),
  );
  expect([png.width, png.height]).toEqual([324, 432]);
  await page.goto("/tools/pdf/compress");
  await page.locator("input[type=file]").setInputFiles(input);
  await page.getByRole("button", { name: "开始处理" }).click();
  const pdf = await PDFDocument.load(await download(page));
  expect(pdf.getPage(0).getSize()).toEqual({ width: 240, height: 320 });
});

test("account results support select all, select none and 20-item paging", async ({
  page,
}) => {
  const offsets = [];
  const accountUrls = [];
  let jobSequence = 0;
  await page.route("**/api/account", async (route) => {
    const request = route.request();
    const body = request.postDataJSON();
    const offset = body.offset || 0;
    offsets.push(offset);
    accountUrls.push(body.url);
    const count = offset === 0 ? 20 : 2;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        platform: "xiaohongshu",
        title: "分页测试账号",
        creator: "分页测试账号",
        sourceUrl: "https://www.xiaohongshu.com/user/profile/test-profile",
        offset,
        pageSize: 20,
        hasPrevious: offset > 0,
        hasNext: offset === 0,
        entries: Array.from({ length: count }, (_, index) => ({
          id: `item-${offset + index}`,
          title: `作品 ${offset + index + 1}`,
          url: `https://www.xiaohongshu.com/explore/${String(offset + index).padStart(24, "0")}`,
          creator: "分页测试账号",
        })),
      }),
    });
  });
  await page.route("**/api/jobs", async (route) => {
    jobSequence += 1;
    const body = route.request().postDataJSON();
    await route.fulfill({
      status: 202,
      contentType: "application/json",
      body: JSON.stringify({
        id: `job-${jobSequence}`,
        state: "completed",
        platform: "xiaohongshu",
        preset: body.preset,
        progress: 100,
        downloadUrl: `/api/jobs/job-${jobSequence}/download`,
      }),
    });
  });
  await page.goto("/tools/video/account");
  await page
    .getByPlaceholder("粘贴抖音、小红书或 Instagram 主页链接")
    .fill("分页测试账号 xhslink.cn/o/test-profile，复制后打开小红书");
  await page.getByRole("button", { name: "读取作品" }).click();
  await expect(page.getByText("已选择 20 / 20")).toBeVisible();
  await page.getByRole("button", { name: "全不选", exact: true }).click();
  await expect(page.getByText("已选择 0 / 20")).toBeVisible();
  await page.getByRole("button", { name: "全选", exact: true }).click();
  await expect(page.getByText("已选择 20 / 20")).toBeVisible();
  await page.getByRole("button", { name: "向后采集（20 条）" }).click();
  await expect(page.getByText("当前第 21–22 条")).toBeVisible();
  await expect(page.getByText("已选择 2 / 2")).toBeVisible();
  await page.getByRole("button", { name: "开始 2 个任务" }).click();
  await expect(page.getByText("采集任务已完成 · 2 / 2")).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "采集任务完成情况" }),
  ).toHaveAttribute("aria-valuenow", "100");
  await expect
    .poll(() =>
      page.locator(".archive-bar").evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return rect.top >= -1 && rect.top < window.innerHeight;
      }),
    )
    .toBe(true);
  await page.getByRole("button", { name: "向前采集（20 条）" }).click();
  await expect(page.getByText("当前第 1–20 条")).toBeVisible();
  expect(offsets).toEqual([0, 20, 0]);
  expect(accountUrls[0]).toBe("https://xhslink.cn/o/test-profile");
});

test("mobile keeps tools, warns for intensive work without overflow", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile",
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:4181/tools/image/ocr");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "仍然继续" }).click();
  await expect(page.getByRole("button", { name: "开始识别" })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "artifacts/workspace-mobile.png",
    fullPage: true,
  });
  await context.close();
});
test("API rejects cross-site requests and never returns cookie contents", async ({
  request,
}) => {
  const rejected = await request.get("/api/cookies/xiaohongshu", {
    headers: { Origin: "https://untrusted.example" },
  });
  expect(rejected.status()).toBe(403);
  const fakeCookie =
    "# Netscape HTTP Cookie File\n.xiaohongshu.com\tTRUE\t/\tTRUE\t0\tsession\tfixture-not-a-real-credential\n";
  const saved = await request.put("/api/cookies/xiaohongshu", {
    data: fakeCookie,
    headers: { "Content-Type": "text/plain" },
  });
  expect(saved.status()).toBe(200);
  const status = await request.get("/api/cookies/xiaohongshu");
  expect(await status.text()).not.toContain("fixture-not-a-real-credential");
  expect((await status.json()).configured).toBe(true);
  await request.delete("/api/cookies/xiaohongshu");
  expect(
    (await (await request.get("/api/cookies/xiaohongshu")).json()).configured,
  ).toBe(false);
});

test("text stats, tracking cleanup and file hashes show real values", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.crypto, "subtle", {
      configurable: true,
      writable: true,
      value: undefined,
    });
  });
  await page.goto("/tools/text/stats");
  await page.getByLabel("待统计文本").fill("拾光工作台\nhello");
  await expect(
    page.locator(".stat-card").filter({ hasText: "汉字" }).locator("strong"),
  ).toHaveText("5");
  await expect(
    page.locator(".stat-card").filter({ hasText: "行数" }).locator("strong"),
  ).toHaveText("2");
  await expect(
    page
      .locator(".stat-card")
      .filter({ hasText: "UTF-8 字节" })
      .locator("strong"),
  ).toHaveText(String(new TextEncoder().encode("拾光工作台\nhello").length));

  await page.goto("/tools/text/untrack");
  await page
    .getByLabel("分享文案或链接")
    .fill(
      "看这条 https://www.xiaohongshu.com/explore/abcd?utm_source=copy&spm=1.2&name=keep 谢谢",
    );
  await expect(page.locator("textarea[readonly]")).toHaveValue(
    "https://www.xiaohongshu.com/explore/abcd?name=keep",
  );
  await expect(page.locator(".result-panel")).toContainText("utm_source");

  const payload = Buffer.from("拾光工作台");
  await page.goto("/tools/text/hash");
  await page.locator("input[type=file]").setInputFiles({
    name: "sample.txt",
    mimeType: "text/plain",
    buffer: payload,
  });
  await expect(page.locator(".hash-value").nth(0)).toHaveText(
    createHash("sha256").update(payload).digest("hex"),
  );
  await expect(page.locator(".hash-value").nth(1)).toHaveText(
    createHash("md5").update(payload).digest("hex"),
  );
});

test("invoice collage PDF and reimbursement CSV come from real files", async ({
  page,
}) => {
  await page.goto("/tools/image/collage");
  await page
    .locator("input[type=file]")
    .setInputFiles([
      testImage(),
      { ...testImage(), name: "second.png" },
      { ...testImage(), name: "third.png" },
    ]);
  await page.getByRole("button", { name: "开始拼版" }).click();
  await expect(page.getByAltText("拼版首页预览")).toBeVisible();
  const collage = await PDFDocument.load(await download(page, "下载 A4 PDF"));
  expect(collage.getPageCount()).toBe(2);
  const size = collage.getPage(0).getSize();
  expect(Math.round(size.width)).toBe(595);
  expect(Math.round(size.height)).toBe(842);

  const invoice = await PDFDocument.create();
  const sheet = invoice.addPage([420, 560]);
  const font = await invoice.embedFont(StandardFonts.Helvetica);
  sheet.drawText("Total (small) ¥1,234.50 dining", {
    x: 36,
    y: 420,
    size: 16,
    font,
  });
  await page.goto("/tools/pdf/invoice");
  await page.locator("input[type=file]").setInputFiles({
    name: "20251006-餐饮.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await invoice.save()),
  });
  await page.getByRole("button", { name: "读取发票" }).click();
  await expect(
    page.getByRole("cell", { name: "20251006-餐饮.pdf", exact: true }),
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByRole("combobox", { name: "20251006-餐饮.pdf 事由" }),
  ).toContainText("餐饮");
  await expect(page.getByLabel("20251006-餐饮.pdf 金额")).toHaveValue(
    "1234.50",
  );
  await expect(page.getByLabel("20251006-餐饮.pdf 年份")).toHaveValue("2025");
  const csv = (await download(page, "下载 CSV")).toString("utf8");
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv).toContain("序号,事由,金额,发票开具年份,备注（发票抬头）");
  expect(csv).toContain("餐饮");
  expect(csv).toContain("￥1234.50");
  expect(csv).toContain("合计,￥1234.50");
  const xlsx = await JSZip.loadAsync(await download(page, "下载 Excel"));
  const worksheet = await xlsx
    .file("xl/worksheets/sheet1.xml")
    ?.async("string");
  expect(worksheet).toContain("餐饮");
  expect(worksheet).toContain("1234.50");
});
