import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  rm,
  writeFile,
  readFile,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";

const directory = await mkdtemp(join(tmpdir(), "allmighty-test-"));
process.env.DATA_DIR = directory;
const {
  parseRange,
  zipFiles,
  zipDirectory,
  createDownloadJob,
  cancelDownloadJob,
  sanitizeExportName,
  materializeBatch,
} = await import("../api/jobs.mjs");
test.after(async () => {
  await rm(directory, { recursive: true, force: true });
});

test("HTTP byte ranges include suffix semantics and invalid inputs", () => {
  assert.deepEqual(parseRange("bytes=0-4", 10), { start: 0, end: 4 });
  assert.deepEqual(parseRange("bytes=-4", 10), { start: 6, end: 9 });
  assert.deepEqual(parseRange("bytes=7-", 10), { start: 7, end: 9 });
  assert.deepEqual(parseRange("bytes=-40", 10), { start: 0, end: 9 });
  for (const range of [
    "bytes=-",
    "bytes=-0",
    "bytes=10-",
    "bytes=5-1",
    "bytes=0-1,3-4",
  ])
    assert.equal(parseRange(range, 10), false);
});
test("ZIP contains real files and server manifest", async () => {
  const path = join(directory, "hello.txt"),
    output = join(directory, "result.zip");
  await writeFile(path, "你好，拾光");
  await zipFiles(output, [{ path }], { entries: [{ file: "01-hello.txt" }] });
  const zip = await JSZip.loadAsync(await readFile(output));
  assert.equal(await zip.file("01-hello.txt").async("string"), "你好，拾光");
  assert.equal(
    JSON.parse(await zip.file("manifest.json").async("string")).entries.length,
    1,
  );
});

test("directory ZIP preserves nested Unicode paths, literal brackets, hidden files and empty folders", async () => {
  const source = join(directory, "目录兼容[1]");
  await mkdir(join(source, "相册", "空文件夹"), { recursive: true });
  await writeFile(
    join(source, "相册", "原图[1].jpg"),
    Buffer.from([0, 1, 2, 253, 254, 255]),
  );
  await writeFile(join(source, ".元数据.json"), '{"title":"拾光"}');
  await writeFile(join(source, "说明.txt"), "中文作品归档");
  const output = join(directory, "directory-compatibility.zip");
  await zipDirectory(output, source);
  const zip = await JSZip.loadAsync(await readFile(output));
  assert.deepEqual(
    await zip.file("相册/原图[1].jpg").async("nodebuffer"),
    Buffer.from([0, 1, 2, 253, 254, 255]),
  );
  assert.equal(
    await zip.file(".元数据.json").async("string"),
    '{"title":"拾光"}',
  );
  assert.equal(await zip.file("说明.txt").async("string"), "中文作品归档");
  assert.equal(zip.files["相册/空文件夹/"].dir, true);
  assert.ok(
    Object.keys(zip.files).every(
      (name) => !name.includes("\\") && !name.startsWith("/"),
    ),
  );
});

test("an empty source directory still produces a valid completed ZIP", async () => {
  const source = join(directory, "empty-source");
  await mkdir(source);
  const output = join(directory, "empty-directory.zip");
  await zipDirectory(output, source);
  const zip = await JSZip.loadAsync(await readFile(output));
  assert.deepEqual(Object.keys(zip.files), []);
});
test("sanitizeExportName strips traversal, controls and overlong titles", () => {
  assert.equal(sanitizeExportName("../etc/passwd"), "etc passwd");
  assert.equal(sanitizeExportName("..\0.."), "item");
  assert.equal(sanitizeExportName(".."), "item");
  assert.equal(sanitizeExportName("."), "item");
  assert.equal(sanitizeExportName(""), "item");
  assert.equal(sanitizeExportName("   "), "item");
  assert.equal(sanitizeExportName("a".repeat(200)).length, 80);
  assert.equal(sanitizeExportName("作品:*标题?"), "作品 标题");
  assert.equal(sanitizeExportName("custom", "images"), "custom");
  assert.equal(sanitizeExportName("..", "images"), "images");
});

test("materializeBatch copies original gallery files without nested archives", async () => {
  const gallerySource = join(directory, "gallery-source");
  await mkdir(gallerySource, { recursive: true });
  const imagesZip = join(gallerySource, "images.zip");
  const video = join(directory, "clip.mp4");
  await writeFile(imagesZip, "delivery-zip-placeholder");
  await writeFile(join(gallerySource, "image-001.jpg"), "fake-jpeg");
  await writeFile(join(gallerySource, "video-002.mp4"), "live-video");
  await writeFile(join(gallerySource, "nested.zip"), "should-not-copy");
  await writeFile(video, "video-bytes");
  const dest = join(directory, "bundle");
  await mkdir(dest, { recursive: true });
  const manifest = await materializeBatch(
    [
      {
        id: "11111111-1111-1111-1111-111111111111",
        url: "https://www.xiaohongshu.com/explore/aaaaaaaaaaaaaaaaaaaaaaaa",
        platform: "xiaohongshu",
        preset: "images",
        title: "../unsafe:*图文",
        filename: "images.zip",
        filePath: imagesZip,
      },
      {
        id: "22222222-2222-2222-2222-222222222222",
        url: "https://www.douyin.com/video/1234567890123",
        platform: "douyin",
        preset: "best",
        filename: "clip.mp4",
        filePath: video,
      },
    ],
    dest,
  );
  const names = await readdir(dest);
  assert.ok(names.includes("01-unsafe 图文"));
  assert.ok(names.includes("02-clip.mp4"));
  assert.ok(names.includes("manifest.json"));
  assert.equal(
    await readFile(join(dest, "01-unsafe 图文", "image-001.jpg"), "utf8"),
    "fake-jpeg",
  );
  assert.equal(
    await readFile(join(dest, "01-unsafe 图文", "video-002.mp4"), "utf8"),
    "live-video",
  );
  const packed = await readdir(join(dest, "01-unsafe 图文"));
  assert.ok(!packed.some((name) => name.endsWith(".zip")));
  assert.equal(manifest.entries[0].file, "01-unsafe 图文");
  assert.equal(manifest.entries[1].file, "02-clip.mp4");
});

test("job creation rejects unsupported formats and unsafe source URLs", async () => {
  await assert.rejects(
    createDownloadJob({ url: "http://127.0.0.1/", preset: "best" }),
  );
  await assert.rejects(
    createDownloadJob({
      url: "https://www.douyin.com/video/1234567890123",
      preset: "__proto__",
    }),
  );
  assert.equal(await cancelDownloadJob("unknown"), null);
});
