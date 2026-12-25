import { test, expect } from "@playwright/test";

test("Cookie files can be imported, updated, reused across collectors and deleted without extension pairing", async ({
  page,
  request,
}) => {
  const api = "/api/cookies/instagram";
  const secret = "fixture-cookie-import-not-a-real-credential";
  const syncRequests = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname.startsWith("/api/cookies/sync"))
      syncRequests.push(req.url());
  });
  const cookieFile = (expires) => ({
    name: "cookies.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      `# Netscape HTTP Cookie File\n.instagram.com\tTRUE\t/\tTRUE\t${expires}\tsessionid\t${secret}\n`,
    ),
  });
  await request.delete(api);
  try {
    await page.goto("/tools/video/media");
    await expect(
      page.getByRole("button", { name: "导入 Cookie", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "下载扩展", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "生成同步口令", exact: true }),
    ).toHaveCount(0);
    await page
      .getByLabel("作品分享链接")
      .fill("https://www.instagram.com/p/fixture/");
    await expect(
      page.getByRole("button", { name: "导入 Cookie", exact: true }),
    ).toBeEnabled();
    const input = page.getByLabel("Netscape Cookie 文件");
    const invalid = {
      name: "cookies.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not a Netscape cookie file"),
    };
    await input.setInputFiles(invalid);
    await expect(page.getByRole("status")).toContainText(
      "请上传 Netscape cookies.txt 文件",
    );
    expect((await (await request.get(api)).json()).configured).toBe(false);

    await input.setInputFiles(cookieFile(1));
    await expect(page.getByRole("status")).toContainText("Cookie 已安全保存");
    await expect(page.locator(".cookie-control small")).toContainText(
      "登录 Cookie 已过期",
    );
    await expect(
      page.getByRole("button", { name: "更新 Cookie", exact: true }),
    ).toBeEnabled();
    await input.setInputFiles(cookieFile(0));
    await expect(page.locator(".cookie-control small")).toContainText(
      "已导入会话 Cookie",
    );
    const saved = await request.get(api);
    expect(await saved.text()).not.toContain(secret);
    expect((await saved.json()).authState).toBe("session");
    await expect(page.locator(".cookie-control")).not.toContainText(secret);

    await page.reload();
    await page
      .getByLabel("作品分享链接")
      .fill("https://www.instagram.com/p/fixture/");
    await expect(page.locator(".cookie-control small")).toContainText(
      "已导入会话 Cookie",
    );
    await page.goto("/tools/video/account");
    await page
      .getByLabel("创作者主页链接")
      .fill("https://www.instagram.com/fixture/");
    await expect(page.locator(".cookie-control small")).toContainText(
      "已导入会话 Cookie",
    );
    await expect(
      page.getByRole("button", { name: "更新 Cookie", exact: true }),
    ).toBeEnabled();
    await page.getByLabel("Netscape Cookie 文件").setInputFiles(invalid);
    await expect(page.getByRole("status")).toContainText(
      "请上传 Netscape cookies.txt 文件",
    );
    expect((await (await request.get(api)).json()).authState).toBe("session");
    page.once("dialog", (dialog) => dialog.accept());
    await page
      .getByRole("button", { name: "删除Instagram Cookie", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("Cookie 已删除");
    await expect(
      page.getByRole("button", { name: "导入 Cookie", exact: true }),
    ).toBeEnabled();
    expect((await (await request.get(api)).json()).configured).toBe(false);
    expect(syncRequests).toEqual([]);
  } finally {
    await request.delete(api);
  }
});
