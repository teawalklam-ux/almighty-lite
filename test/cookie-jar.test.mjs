import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import JSZip from "jszip";
import {
  cookieQueryDomain,
  isSyncToken,
  normalizeBaseUrl,
  platformForHostname,
} from "../browser-extension/chrome/sync-core.mjs";
import { mergeSetCookies, summarizeCookies } from "../api/cookie-jar.mjs";

const directory = await mkdtemp(join(tmpdir(), "allmighty-cookies-"));
process.env.DATA_DIR = directory;
process.env.COOKIES_DIR = join(directory, "cookies");
const { handleApi } = await import("../api/http.mjs");
const { absorbResponseCookies } = await import("../api/engine.mjs");
const secret = "fixture-not-a-real-credential";
const host = "127.0.0.1:4174";

test.after(async () => {
  await rm(directory, { recursive: true, force: true });
});

function invoke(
  method,
  url,
  { headers = {}, body = "", ip = "127.0.0.1" } = {},
) {
  const req = new Readable({
    read() {
      if (body) this.push(body);
      this.push(null);
    },
  });
  req.method = method;
  req.url = url;
  req.headers = { host, ...headers };
  req.socket = { remoteAddress: ip };
  let status = 0;
  let responseHeaders = {};
  let payload = "";
  const res = {
    writeHead(code, header) {
      status = code;
      responseHeaders = header || {};
    },
    end(data) {
      payload = data ?? "";
    },
  };
  return handleApi(req, res).then(() => ({
    status,
    headers: responseHeaders,
    body: payload,
    text() {
      return Buffer.isBuffer(payload)
        ? payload.toString("utf8")
        : String(payload);
    },
  }));
}

test("manual Cookie imports validate files before replacing the platform jar", async () => {
  const contents = `# Netscape HTTP Cookie File\n.douyin.com\tTRUE\t/\tTRUE\t0\tsessionid\t${secret}\n.evil.test\tTRUE\t/\tTRUE\t0\tsessionid\tforeign-fixture\n`;
  const saved = await invoke("PUT", "/api/cookies/douyin", { body: contents });
  assert.equal(saved.status, 200);
  const path = join(directory, "cookies", "douyin.txt");
  const before = await readFile(path, "utf8");
  assert.ok(before.includes(secret));
  assert.equal(before.includes("foreign-fixture"), false);
  for (const body of [
    "not a Netscape cookie file",
    "# Netscape HTTP Cookie File\n",
    "# Netscape HTTP Cookie File\n.evil.test\tTRUE\t/\tTRUE\t0\tsessionid\tforeign-fixture\n",
  ]) {
    const rejected = await invoke("PUT", "/api/cookies/douyin", { body });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.text().includes(secret), false);
    assert.equal(await readFile(path, "utf8"), before);
  }
  const status = await invoke("GET", "/api/cookies/douyin");
  assert.equal(JSON.parse(status.text()).count, 1);
  assert.equal(status.text().includes(secret), false);
  await invoke("DELETE", "/api/cookies/douyin");
});

test("set-cookie writeback refreshes the jar and drops other domains", () => {
  const now = 1_800_000_000;
  const original = `# Netscape HTTP Cookie File
.douyin.com\tTRUE\t/\tTRUE\t${now + 5000}\tsessionid\told-secret
`;
  const merged = mergeSetCookies(
    original,
    [
      `sessionid=${secret}; Domain=.douyin.com; Path=/; Max-Age=86400; Secure; HttpOnly`,
      "visitor=no; Domain=.evil.test; Path=/",
      "sessionid=delete-me; Domain=.douyin.com; Path=/; Max-Age=0",
    ],
    "https://www.douyin.com/video/1",
    ["douyin.com", "iesdouyin.com"],
    now,
  );
  assert.equal(merged.changed, true);
  assert.equal(merged.contents.includes(secret), false);
  assert.equal(merged.contents.includes("old-secret"), false);
  assert.equal(merged.contents.includes("evil.test"), false);
  const summary = summarizeCookies(merged.contents, "douyin", now);
  assert.equal(summary.authState, "missing");
  assert.equal(JSON.stringify(summary).includes(secret), false);
});

test("fresh session cookie is summarized without its value", () => {
  const now = 1_800_000_000;
  const merged = mergeSetCookies(
    "# Netscape HTTP Cookie File\n",
    "sessionid=kept-secret; Domain=.douyin.com; Path=/; Max-Age=864000; Secure; HttpOnly",
    "https://www.douyin.com/video/1",
    ["douyin.com"],
    now,
  );
  assert.match(merged.contents, /#HttpOnly_\.douyin\.com/);
  assert.equal(merged.contents.includes("kept-secret"), true);
  const summary = summarizeCookies(merged.contents, "douyin", now);
  assert.equal(summary.authState, "valid");
  assert.equal(JSON.stringify(summary).includes("kept-secret"), false);
});

test("extension maps supported hosts and rejects lookalikes", () => {
  assert.equal(platformForHostname("www.douyin.com"), "douyin");
  assert.equal(cookieQueryDomain("www.iesdouyin.com"), "iesdouyin.com");
  assert.equal(platformForHostname("www.xiaohongshu.com"), "xiaohongshu");
  assert.equal(platformForHostname("www.bilibili.com"), "bilibili");
  assert.equal(platformForHostname("douyin.com.evil.test"), null);
  assert.equal(
    normalizeBaseUrl("http://192.168.0.10:4174/tools/video/media"),
    "http://192.168.0.10:4174",
  );
  assert.equal(isSyncToken("a".repeat(64)), true);
  assert.equal(isSyncToken("short"), false);
  assert.throws(
    () => normalizeBaseUrl("http://user:password@192.168.0.10"),
    /账号或密码/,
  );
});

test("cross-site calls stay blocked except a paired cookie sync", async () => {
  const rejected = await invoke("GET", "/api/cookies/douyin", {
    headers: { origin: "https://untrusted.example" },
    ip: "203.0.113.10",
  });
  assert.equal(rejected.status, 403);

  const blockedSync = await invoke("POST", "/api/cookies/sync", {
    headers: {
      origin: "chrome-extension://fixture",
      "sec-fetch-site": "cross-site",
      authorization: `Bearer ${"ab".repeat(32)}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ platform: "douyin", cookies: [] }),
    ip: "203.0.113.11",
  });
  assert.equal(blockedSync.status, 403);
  assert.equal(blockedSync.text().includes(secret), false);

  const minted = await invoke("POST", "/api/cookies/sync-token", {
    headers: { origin: `http://${host}` },
    ip: "203.0.113.12",
  });
  assert.equal(minted.status, 200);
  const token = JSON.parse(minted.text()).token;
  assert.match(token, /^[a-f0-9]{64}$/);

  const status = await invoke("GET", "/api/cookies/sync-token", {
    headers: { origin: `http://${host}` },
    ip: "203.0.113.13",
  });
  assert.equal(JSON.parse(status.text()).configured, true);
  assert.equal(status.text().includes(token), false);

  const blockedMint = await invoke("POST", "/api/cookies/sync-token", {
    headers: { origin: "https://untrusted.example" },
    ip: "203.0.113.14",
  });
  assert.equal(blockedMint.status, 403);

  const expires = Math.floor(Date.now() / 1000) + 10 * 24 * 3600;
  const synced = await invoke("POST", "/api/cookies/sync", {
    headers: {
      origin: "chrome-extension://fixture",
      "sec-fetch-site": "cross-site",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      platform: "douyin",
      cookies: [
        {
          domain: ".douyin.com",
          name: "sessionid",
          value: secret,
          path: "/",
          secure: true,
          httpOnly: true,
          expires,
          hostOnly: false,
        },
        {
          domain: ".evil.test",
          name: "sessionid",
          value: "other-secret",
          path: "/",
          secure: true,
          httpOnly: true,
          expires,
          hostOnly: false,
        },
      ],
    }),
    ip: "203.0.113.15",
  });
  assert.equal(synced.status, 200);
  const payload = JSON.parse(synced.text());
  assert.equal(payload.configured, true);
  assert.equal(payload.authState, "valid");
  assert.equal(synced.text().includes(secret), false);
  assert.equal(synced.text().includes("other-secret"), false);
  const stored = await readFile(
    join(directory, "cookies", "douyin.txt"),
    "utf8",
  );
  assert.equal(stored.includes(secret), true);
  assert.equal(stored.includes("evil.test"), false);

  const listed = await invoke("GET", "/api/cookies/douyin", {
    headers: { origin: `http://${host}` },
    ip: "203.0.113.16",
  });
  assert.equal(listed.text().includes(secret), false);

  const overwritten = await absorbResponseCookies(
    "douyin",
    "https://www.douyin.com/video/1",
    {
      "set-cookie": [
        "sessionid=rotated-secret; Domain=.douyin.com; Path=/; Max-Age=864000; Secure; HttpOnly",
      ],
    },
  );
  assert.equal(overwritten, true);
  const rotated = await readFile(
    join(directory, "cookies", "douyin.txt"),
    "utf8",
  );
  assert.equal(rotated.includes("rotated-secret"), true);
  assert.equal(rotated.includes(secret), false);

  const stillBlocked = await invoke("PUT", "/api/cookies/douyin", {
    headers: {
      origin: "chrome-extension://fixture",
      authorization: `Bearer ${token}`,
      "content-type": "text/plain",
    },
    body: `# Netscape HTTP Cookie File\n.douyin.com\tTRUE\t/\tTRUE\t0\tsessionid\t${secret}\n`,
    ip: "203.0.113.17",
  });
  assert.equal(stillBlocked.status, 403);
  const afterRejectedWrite = await readFile(
    join(directory, "cookies", "douyin.txt"),
    "utf8",
  );
  assert.equal(afterRejectedWrite.includes("rotated-secret"), true);
  assert.equal(afterRejectedWrite.includes(secret), false);
});

test("extension archive is a real zip and is not cross-site readable", async () => {
  const zip = await invoke("GET", "/api/cookies/sync-extension", {
    headers: { origin: `http://${host}` },
    ip: "203.0.113.20",
  });
  assert.equal(zip.status, 200);
  assert.match(String(zip.headers["Content-Type"]), /zip/);
  const archive = await JSZip.loadAsync(zip.body);
  const manifest = JSON.parse(
    await archive.file("manifest.json").async("string"),
  );
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.action.default_popup, "popup.html");
  assert.ok(archive.file("popup.js"));
  assert.ok(archive.file("sync-core.mjs"));
  assert.ok(archive.file("sniff-core.mjs"));
  assert.ok(archive.file("background.js"));

  const rejected = await invoke("GET", "/api/cookies/sync-extension", {
    headers: { origin: "https://untrusted.example" },
    ip: "203.0.113.21",
  });
  assert.equal(rejected.status, 403);
});
