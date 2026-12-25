import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  use: { baseURL: "http://127.0.0.1:4181", viewport: { width: 1440, height: 1000 }, channel: process.platform === "win32" ? "msedge" : "chromium", screenshot: "only-on-failure", trace: "retain-on-failure" },
  outputDir: "artifacts/playwright",
  webServer: { command: "node server.mjs", env: { PORT: "4181", DATA_DIR: "artifacts/test-data" }, url: "http://127.0.0.1:4181", reuseExistingServer: false, timeout: 30_000 },
});
