import test from "node:test";
import assert from "node:assert/strict";
import {
  extractSupportedUrl,
  inspectMediaUrl,
  isCreatorHomePath,
  guestPageUrls,
  ytDlpSourceUrl,
} from "../api/platforms.mjs";
import { resolveAccount } from "../api/resolver.mjs";

test("recognizes supported platform and subdomains", () => {
  assert.equal(
    inspectMediaUrl("https://www.bilibili.com/video/BV1xx411c7mD").platform.id,
    "bilibili",
  );
  assert.equal(
    inspectMediaUrl("https://v.douyin.com/example/").platform.id,
    "douyin",
  );
  assert.equal(
    inspectMediaUrl("https://www.xiaohongshu.com/explore/example").platform.id,
    "xiaohongshu",
  );
  assert.equal(
    inspectMediaUrl("https://www.iesdouyin.com/share/video/7381313496199253288")
      .platform.id,
    "douyin",
  );
  assert.equal(
    inspectMediaUrl("https://www.instagram.com/p/DExample01/").platform.id,
    "instagram",
  );
});

test("extracts supported URLs from copied titles and scheme-less short links", () => {
  assert.equal(
    extractSupportedUrl(
      "无人机作品 https://v.douyin.com/AbCd123/ 复制此链接，打开抖音搜索",
    ),
    "https://v.douyin.com/AbCd123/",
  );
  assert.equal(
    extractSupportedUrl("笔记标题：xhslink.cn/o/example123，更多描述"),
    "https://xhslink.cn/o/example123",
  );
  assert.equal(
    inspectMediaUrl("分享：b23.tv/BV1xx411c7mD。谢谢").platform.id,
    "bilibili",
  );
  assert.equal(inspectMediaUrl("微博视频 t.cn/A6example").platform.id, "weibo");
  assert.equal(
    inspectMediaUrl("快手作品 v.kuaishou.com/AbCdEf").platform.id,
    "kuaishou",
  );
  assert.equal(
    inspectMediaUrl("Instagram 分享 instagr.am/p/DExample01/").platform.id,
    "instagram",
  );
});

test("rejects lookalike, arbitrary and non-http URLs", () => {
  assert.throws(
    () => inspectMediaUrl("https://bilibili.com.evil.example/video/1"),
    /白名单/,
  );
  assert.throws(
    () => inspectMediaUrl("https://evil.example/path/xhslink.cn/o/fake"),
    /白名单/,
  );
  assert.throws(
    () => inspectMediaUrl("http://127.0.0.1:4173/private"),
    /白名单|端口/,
  );
  assert.throws(() => inspectMediaUrl("file:///etc/passwd"), /http/);
});

test("creator home paths distinguish profiles from share and work links", () => {
  assert.equal(isCreatorHomePath("xiaohongshu", "/user/profile/abc"), true);
  assert.equal(isCreatorHomePath("xiaohongshu", "/explore/abc"), false);
  assert.equal(isCreatorHomePath("douyin", "/user/123"), true);
  assert.equal(isCreatorHomePath("douyin", "/share/user/123"), true);
  assert.equal(isCreatorHomePath("douyin", "/video/123"), false);
  assert.equal(isCreatorHomePath("instagram", "/openai/"), true);
  assert.equal(isCreatorHomePath("instagram", "/reel/"), false);
});

test("normalizes Douyin search overlays to canonical work URLs", () => {
  const result = inspectMediaUrl(
    "https://www.douyin.com/jingxuan/search/%E6%97%A0%E4%BA%BA%E6%9C%BA?modal_id=7381313496199253288&type=general",
  );
  assert.equal(result.platform.id, "douyin");
  assert.equal(
    result.parsed.href,
    "https://www.douyin.com/video/7381313496199253288",
  );
  assert.match(result.originalUrl, /jingxuan\/search/);
});

test("Douyin guest pages prefer iesdouyin share URLs without cookies", () => {
  const href = "https://www.douyin.com/video/7381313496199253288";
  assert.deepEqual(guestPageUrls(href, "douyin"), [
    href,
    "https://www.iesdouyin.com/share/video/7381313496199253288",
    "https://www.iesdouyin.com/share/note/7381313496199253288",
  ]);
  assert.equal(
    ytDlpSourceUrl(href, "douyin", false),
    "https://www.iesdouyin.com/share/video/7381313496199253288",
  );
  assert.equal(ytDlpSourceUrl(href, "douyin", true), href);
  assert.equal(
    ytDlpSourceUrl("https://www.bilibili.com/video/BV1xx411c7mD", "bilibili"),
    "https://www.bilibili.com/video/BV1xx411c7mD",
  );
});

test("account pagination accepts bounded 20-item offsets only", async () => {
  for (const offset of [-20, 1, 1000, 20.5])
    await assert.rejects(
      resolveAccount("https://www.xiaohongshu.com/user/profile/example", {
        offset,
      }),
      /20 的倍数/,
    );
});
