import { test, expect } from "@playwright/test";

test("media access choice reaches resolution and download while reuse handles stay opaque", async ({
  page,
}) => {
  const resolves = [],
    jobs = [];
  const sourceUrl = "https://www.douyin.com/video/1234567890123456789";
  await page.route("**/api/cookies/douyin", (route) =>
    route.fulfill({
      json: { configured: true, authState: "session" },
    }),
  );
  await page.route("**/api/resolve", async (route) => {
    const body = route.request().postDataJSON();
    resolves.push(body);
    await route.fulfill({
      json: {
        id: "fixture",
        sourceUrl,
        platform: "douyin",
        title: "公开媒体测试",
        creator: "fixture",
        duration: "页面视频",
        access: body.access === "authenticated" ? "authenticated" : "guest",
        requestedAccess: body.access,
        resolutionId: "11111111-1111-4111-8111-111111111111",
        formats: [
          { id: "best", label: "原片视频", detail: "保存作品视频", ext: "mp4" },
        ],
      },
    });
  });
  await page.route("**/api/jobs", async (route) => {
    jobs.push(route.request().postDataJSON());
    await route.fulfill({
      status: 202,
      json: {
        id: "fixture-job",
        state: "failed",
        platform: "douyin",
        preset: "best",
        progress: 0,
        error: "测试任务已停止",
      },
    });
  });
  await page.goto("/tools/video/media");
  await page.getByLabel("作品分享链接").fill(sourceUrl);
  await page.getByRole("button", { name: "解析", exact: true }).click();
  await expect(page.getByText("已通过公开访问解析，无需 Cookie")).toBeVisible();
  expect(resolves[0]).toEqual({ url: sourceUrl, access: "auto" });
  await page.getByRole("button", { name: /原片视频/ }).click();
  await expect.poll(() => jobs.length).toBe(1);
  expect(jobs[0]).toEqual({
    url: sourceUrl,
    preset: "best",
    access: "auto",
    resolutionId: "11111111-1111-4111-8111-111111111111",
  });
  await page.getByRole("combobox", { name: "访问方式" }).click();
  await page
    .getByRole("option", { name: "仅公开访问（不使用 Cookie）", exact: true })
    .click();
  await expect(page.getByText("公开媒体测试")).not.toBeVisible();
  await page.getByRole("button", { name: "解析", exact: true }).click();
  await expect.poll(() => resolves.length).toBe(2);
  expect(resolves[1].access).toBe("guest");
  await expect(page.getByText("已通过公开访问解析，无需 Cookie")).toBeVisible();
  await page.getByRole("combobox", { name: "访问方式" }).click();
  await page
    .getByRole("option", { name: "使用已导入 Cookie", exact: true })
    .click();
  await page.getByRole("button", { name: "解析", exact: true }).click();
  await expect(page.getByText("已使用导入的 Cookie 解析")).toBeVisible();
  expect(resolves[2].access).toBe("authenticated");
});
