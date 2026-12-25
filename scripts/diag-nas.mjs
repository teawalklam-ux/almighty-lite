#!/usr/bin/env node
// Diagnostics only: no cookie/password/url contents.
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

const downloads = "/data/downloads";
const cookies = "/data/cookies";

const jobs = [];
for (const name of await readdir(downloads).catch(() => [])) {
  try {
    const raw = JSON.parse(
      await readFile(join(downloads, name, "job.json"), "utf8"),
    );
    jobs.push({
      id: raw.id,
      state: raw.state,
      preset: raw.preset,
      error: raw.error,
      filename: raw.filename,
      createdAt: raw.createdAt,
      completedAt: raw.completedAt,
    });
  } catch {}
}
jobs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
console.log("JOBS", JSON.stringify(jobs.slice(0, 20)));

const cookieStatus = [];
for (const name of await readdir(cookies).catch(() => [])) {
  if (name.startsWith(".")) continue;
  try {
    const info = await stat(join(cookies, name));
    const text = await readFile(join(cookies, name), "utf8");
    const lines = text
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.startsWith("#"));
    cookieStatus.push({
      file: name,
      bytes: info.size,
      mode: (info.mode & 0o777).toString(8),
      lines: lines.length,
      hasNetscapeHeader: /Netscape|HTTP Cookie File/i.test(text.slice(0, 200)),
    });
  } catch {}
}
console.log("COOKIES", JSON.stringify(cookieStatus));
