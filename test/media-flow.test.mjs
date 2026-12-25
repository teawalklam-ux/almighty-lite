import test, { mock } from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = await mkdtemp(join(tmpdir(), "shiguang-media-flow-"));
process.env.DATA_DIR = root;
process.env.COOKIES_DIR = join(root, "cookies");
const { saveCookieFile, getCookiePath } = await import("../api/engine.mjs");
const { publicResponse } = await import("../api/platform-state.mjs");
const { resolveMedia } = await import("../api/resolver.mjs");
const { createDownloadJob, getDownloadJob, getDownloadFile } =
  await import("../api/jobs.mjs");
const { mediaResolutions, cookieRevision } =
  await import("../api/media-resolutions.mjs");
const source = "https://www.douyin.com/video/1234567890123456789";
const signed =
  "https://v3-web.douyinvod.com/original.mp4?signature=fixture-private";
const videoBytes = Buffer.from(
  "000000186674797069736f6d0000020069736f6d6d703432",
  "hex",
);
let requests, respond;

test.beforeEach(() => {
  requests = [];
  mock.method(https, "request", (url, options, callback) => {
    const req = new EventEmitter();
    req.setTimeout = () => req;
    req.end = () =>
      queueMicrotask(() => {
        requests.push({ url: url.href, headers: options.headers });
        const result = respond(url, options);
        const response = new PassThrough();
        response.statusCode = result.status ?? 200;
        response.headers = result.headers ?? { "content-type": "video/mp4" };
        callback(response);
        response.end(result.body ?? videoBytes);
      });
    req.destroy = (error) => req.emit("error", error);
    return req;
  });
  syncBuiltinESMExports();
});
test.afterEach(() => {
  mock.restoreAll();
  syncBuiltinESMExports();
});
test.after(async () => {
  await rm(root, { recursive: true, force: true });
});

function pageState(url = signed) {
  return `<script id="RENDER_DATA" type="application/json">${encodeURIComponent(
    JSON.stringify({
      aweme_id: "1234567890123456789",
      desc: "fixture-video",
      author: { nickname: "fixture" },
      video: { play_addr: { url_list: [url] } },
    }),
  )}</script>`;
}
async function waitForJob(id) {
  for (let index = 0; index < 200; index++) {
    const job = getDownloadJob(id);
    if (["completed", "failed", "cancelled"].includes(job?.state)) return job;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("download job did not settle");
}

test("guest page requests omit saved cookies across redirects and never overwrite the cookie jar", async () => {
  await saveCookieFile(
    "douyin",
    "# Netscape HTTP Cookie File\n.douyin.com\tTRUE\t/\tTRUE\t0\tsessionid\tfixture-saved-session\n",
  );
  const before = await readFile(getCookiePath("douyin"), "utf8");
  respond = (url) =>
    url.pathname === "/start"
      ? {
          status: 302,
          headers: {
            location: "/end",
            "set-cookie": [
              "sessionid=fixture-replaced; Domain=.douyin.com; Path=/",
            ],
          },
        }
      : { headers: { "content-type": "text/html" }, body: "ok" };
  const { response } = await publicResponse("https://www.douyin.com/start", {
    hosts: ["douyin.com"],
    platform: "douyin",
    useCookies: false,
  });
  response.destroy();
  assert.equal(requests.length, 2);
  assert.ok(requests.every((item) => !item.headers.Cookie));
  assert.equal(await readFile(getCookiePath("douyin"), "utf8"), before);
});

test("resolve-to-download reuses the private signed address without a second page request", async () => {
  respond = (url) =>
    url.hostname === "www.douyin.com"
      ? { headers: { "content-type": "text/html" }, body: pageState() }
      : { body: videoBytes };
  const result = await resolveMedia(source);
  assert.equal(result.access, "guest");
  assert.ok(result.resolutionId);
  assert.doesNotMatch(JSON.stringify(result), /signature|fixture-private/);
  const job = await createDownloadJob({
    url: result.sourceUrl,
    preset: "best",
    resolutionId: result.resolutionId,
  });
  const completed = await waitForJob(job.id);
  assert.equal(completed.state, "completed", completed.error);
  assert.deepEqual(
    requests.map((item) => item.url),
    [source, signed],
  );
  assert.ok(requests.every((item) => !item.headers.Cookie));
  assert.deepEqual(await readFile(getDownloadFile(job.id).path), videoBytes);
  const metadata = await readFile(
    join(root, "downloads", job.id, "job.json"),
    "utf8",
  );
  assert.doesNotMatch(metadata, /signature|fixture-private|resolutionId/);
  assert.doesNotMatch(JSON.stringify(completed), /signature|fixture-private/);
});

test("expired cached media is refreshed from the post and the renewed bytes are delivered", async () => {
  const renewed =
    "https://v3-web.douyinvod.com/fresh.mp4?signature=fixture-renewed";
  const cached = mediaResolutions.put({
    sourceUrl: source,
    platform: "douyin",
    access: "guest",
    media: { title: "fixture-video", videos: [signed], images: [] },
  });
  respond = (url) =>
    url.href === signed
      ? { status: 410 }
      : url.href === source
        ? { headers: { "content-type": "text/html" }, body: pageState(renewed) }
        : { body: videoBytes };
  const job = await createDownloadJob({
    url: source,
    preset: "best",
    resolutionId: cached.resolutionId,
    access: "guest",
  });
  const completed = await waitForJob(job.id);
  assert.equal(completed.state, "completed", completed.error);
  assert.deepEqual(
    requests.map((item) => item.url),
    [signed, source, renewed],
  );
  assert.deepEqual(await readFile(getDownloadFile(job.id).path), videoBytes);
});

test("authenticated extraction still downloads anonymously first and only adds domain-scoped cookies on denial", async () => {
  const mediaUrl = "https://www.douyin.com/media/original.mp4";
  const cached = mediaResolutions.put({
    sourceUrl: source,
    platform: "douyin",
    access: "authenticated",
    revision: await cookieRevision("douyin"),
    media: { title: "fixture-video", videos: [mediaUrl], images: [] },
  });
  respond = (url, options) =>
    options.headers.Cookie ? { body: videoBytes } : { status: 403 };
  const job = await createDownloadJob({
    url: source,
    preset: "best",
    resolutionId: cached.resolutionId,
    access: "authenticated",
  });
  const completed = await waitForJob(job.id);
  assert.equal(completed.state, "completed", completed.error);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].headers.Cookie, undefined);
  assert.match(requests[1].headers.Cookie, /sessionid=fixture-saved-session/);
  assert.deepEqual(await readFile(getDownloadFile(job.id).path), videoBytes);
});

test("an HTML challenge with an mp4 URL never becomes a successful video file", async () => {
  const cached = mediaResolutions.put({
    sourceUrl: source,
    platform: "douyin",
    access: "guest",
    media: { title: "fixture-video", videos: [signed], images: [] },
  });
  respond = () => ({
    headers: { "content-type": "text/html" },
    body: "<html>challenge</html>",
  });
  const job = await createDownloadJob({
    url: source,
    preset: "best",
    resolutionId: cached.resolutionId,
    access: "guest",
  });
  const failed = await waitForJob(job.id);
  assert.equal(failed.state, "failed");
  assert.equal(getDownloadFile(job.id), null);
  assert.equal(requests.length, 1);
});
