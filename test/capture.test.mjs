import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import {
  describeCapture,
  planCaptures,
} from "../browser-extension/chrome/sniff-core.mjs";

const directory = await mkdtemp(join(tmpdir(), "allmighty-capture-"));
process.env.DATA_DIR = directory;
process.env.COOKIES_DIR = join(directory, "cookies");
const { handleApi } = await import("../api/http.mjs");
const host = "127.0.0.1:4174";
const secret = "fixture-capture-secret";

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
  let payload = "";
  const res = {
    writeHead(code) {
      status = code;
    },
    end(data) {
      payload = data ?? "";
    },
  };
  return handleApi(req, res).then(() => ({
    status,
    text: () =>
      Buffer.isBuffer(payload) ? payload.toString("utf8") : String(payload),
  }));
}

test("sniffed media keeps the file address and hides the access query", () => {
  const described = describeCapture({
    url: `https://v9-web.douyinvod.com/video/clip.mp4?access=${secret}`,
    contentType: "video/mp4",
    referer: "https://www.douyin.com/video/1234567890123",
  });
  assert.equal(described.kind, "video");
  assert.equal(described.url.includes(secret), true);
  assert.equal(described.label.includes(secret), false);
  assert.equal(described.label.startsWith("视频"), true);
  assert.equal(described.referer, "https://www.douyin.com/video/1234567890123");
  assert.equal(
    describeCapture({
      url: "https://sns-img.xhscdn.com/note/photo.jpg",
      contentType: "image/jpeg",
      size: 200 * 1024,
    }).kind,
    "image",
  );
  assert.equal(
    describeCapture({
      url: "https://sns-img.xhscdn.com/note/pixel.jpg",
      contentType: "image/jpeg",
      size: 1024,
    }),
    null,
  );
  assert.equal(
    describeCapture({
      url: `https://evil.test/video/clip.mp4?access=${secret}`,
      contentType: "video/mp4",
    }),
    null,
  );
  assert.equal(
    describeCapture({
      url: "https://v9-web.douyinvod.com.evil.test/clip.mp4",
      contentType: "video/mp4",
    }),
    null,
  );
  assert.equal(
    describeCapture({
      url: "http://127.0.0.1/clip.mp4",
      contentType: "video/mp4",
    }),
    null,
  );
  assert.equal(
    describeCapture({
      url: "https://upos.hdslb.com/live/index.m3u8",
      contentType: "application/vnd.apple.mpegurl",
    }),
    null,
  );
});

test("capture upload rejects foreign addresses and does not echo them", async () => {
  const rejected = await invoke("POST", "/api/captures", {
    headers: {
      origin: "chrome-extension://fixture",
      "sec-fetch-site": "cross-site",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      items: [
        {
          url: `https://v9-web.douyinvod.com/video/clip.mp4?access=${secret}`,
        },
      ],
    }),
    ip: "203.0.113.40",
  });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.text().includes(secret), false);

  const minted = await invoke("POST", "/api/cookies/sync-token", {
    headers: { origin: `http://${host}` },
    ip: "203.0.113.41",
  });
  const token = JSON.parse(minted.text()).token;
  const blocked = await invoke("POST", "/api/captures", {
    headers: {
      origin: "chrome-extension://fixture",
      "sec-fetch-site": "cross-site",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      items: [
        {
          url: `https://evil.test/video/clip.mp4?access=${secret}`,
          contentType: "video/mp4",
        },
      ],
    }),
    ip: "203.0.113.42",
  });
  assert.equal(blocked.status, 400);
  assert.match(blocked.text(), /没有可下载的媒体地址/);
  assert.equal(blocked.text().includes(secret), false);
  assert.throws(
    () => planCaptures(new Array(9).fill({ url: "https://example.com/a.mp4" })),
    /一次最多发送 8 个/,
  );
});
