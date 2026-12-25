import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { md5Hex, sha256Hex } from "../src/lib/file-hash.ts";
import { countText } from "../src/lib/text-stats.ts";
import { stripTrackingParams } from "../src/lib/url-clean.ts";

test("strips tracking parameters from share URLs", () => {
  const cleaned = stripTrackingParams(
    "看这条 https://www.xiaohongshu.com/explore/abcd?utm_source=copy&spm=1.2&xsec_token=tok&name=keep 谢谢",
  );
  assert.equal(
    cleaned.href,
    "https://www.xiaohongshu.com/explore/abcd?name=keep",
  );
  assert.ok(cleaned.removed.includes("utm_source"));
  assert.ok(cleaned.removed.includes("spm"));
  assert.ok(cleaned.removed.includes("xsec_token"));
  assert.equal(cleaned.host, "www.xiaohongshu.com");
});

test("rejects input without a URL", () => {
  assert.throws(() => stripTrackingParams("没有链接的一段话"), /没有识别到/);
});

test("cleans Instagram share parameters while keeping the post path", () => {
  const cleaned = stripTrackingParams(
    "https://www.instagram.com/p/AbC123/?igsh=secret&utm_medium=copy_link",
  );
  assert.equal(cleaned.href, "https://www.instagram.com/p/AbC123/");
  assert.ok(cleaned.removed.includes("igsh"));
  assert.ok(cleaned.removed.includes("utm_medium"));
});

test("counts Han characters, lines and bytes", () => {
  const stats = countText("拾光工作台\nhello");
  assert.equal(stats.han, 5);
  assert.equal(stats.lines, 2);
  assert.equal(stats.bytes, new TextEncoder().encode("拾光工作台\nhello").length);
  assert.equal(stats.withoutWhitespace, 10);
  const empty = countText("");
  assert.deepEqual(empty, {
    han: 0,
    chars: 0,
    lines: 0,
    bytes: 0,
    withoutWhitespace: 0,
  });
});

test("hashes file bytes with SHA-256 and MD5", async () => {
  const bytes = new TextEncoder().encode("拾光工作台");
  const sha = await sha256Hex(bytes);
  const md5 = md5Hex(bytes);
  assert.equal(sha, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(md5, createHash("md5").update(bytes).digest("hex"));
});

test("sha256Hex still works without Web Crypto subtle", async () => {
  const hadOwn = Object.prototype.hasOwnProperty.call(crypto, "subtle");
  const original = Object.getOwnPropertyDescriptor(crypto, "subtle");
  Object.defineProperty(crypto, "subtle", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  try {
    const bytes = new TextEncoder().encode("拾光工作台");
    assert.equal(
      await sha256Hex(bytes),
      createHash("sha256").update(bytes).digest("hex"),
    );
  } finally {
    if (hadOwn && original) Object.defineProperty(crypto, "subtle", original);
    else Reflect.deleteProperty(crypto, "subtle");
  }
});
