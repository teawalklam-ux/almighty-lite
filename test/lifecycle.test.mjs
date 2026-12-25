import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  stat,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";

const directory = await mkdtemp(join(tmpdir(), "allmighty-lifecycle-"));
process.env.DATA_DIR = directory;
const expired = randomUUID(),
  completed = randomUUID(),
  interrupted = randomUUID(),
  gallery = randomUUID();
for (const id of [expired, completed, interrupted]) {
  const location = join(directory, "downloads", id);
  await mkdir(location, { recursive: true });
  await writeFile(join(location, "sample.mp4"), "fixture-only");
  await writeFile(
    join(location, "job.json"),
    JSON.stringify({
      id,
      state: id === interrupted ? "running" : "completed",
      platform: "douyin",
      preset: "best",
      progress: 100,
      filename: "sample.mp4",
      url: "https://www.douyin.com/video/1234567890123",
      expiresAt: new Date(
        Date.now() + (id === expired ? -1000 : 60_000),
      ).toISOString(),
    }),
  );
}
{
  const location = join(directory, "downloads", gallery);
  await mkdir(location, { recursive: true });
  await writeFile(join(location, "image-001.jpg"), "pic-bytes");
  await writeFile(join(location, "images.zip"), "delivery-zip-placeholder");
  await writeFile(
    join(location, "job.json"),
    JSON.stringify({
      id: gallery,
      state: "completed",
      platform: "xiaohongshu",
      preset: "images",
      progress: 100,
      filename: "images.zip",
      title: "图文集",
      url: "https://www.xiaohongshu.com/explore/bbbbbbbbbbbbbbbbbbbbbbbb",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  );
}
const { getDownloadJob, getDownloadFile, createBatchArchive, cleanupJob } =
  await import("../api/jobs.mjs");
test.after(async () => {
  await cleanupJob(completed);
  await cleanupJob(interrupted);
  await cleanupJob(gallery);
  await rm(directory, { recursive: true, force: true });
});

test("restart removes expired jobs and their files", async () => {
  assert.equal(getDownloadJob(expired), null);
  await assert.rejects(stat(join(directory, "downloads", expired)), {
    code: "ENOENT",
  });
});
test("restart restores completed files without exposing source URL", async () => {
  const job = getDownloadJob(completed);
  assert.equal(job.state, "completed");
  assert.equal(job.url, undefined);
  assert.equal(
    await readFile(getDownloadFile(completed).path, "utf8"),
    "fixture-only",
  );
});
test("restart fails interrupted jobs and assigns a cleanup deadline", () => {
  const job = getDownloadJob(interrupted);
  assert.equal(job.state, "failed");
  assert.match(job.error, /重启/);
  assert.ok(new Date(job.expiresAt).getTime() > Date.now());
});
test("restored media can be archived with a matching manifest", async () => {
  const archive = await createBatchArchive({ jobIds: [completed] });
  try {
    const zip = await JSZip.loadAsync(
      await readFile(getDownloadFile(archive.id).path),
    );
    const manifest = JSON.parse(
      await zip.file("manifest.json").async("string"),
    );
    assert.equal(manifest.entries.length, 1);
    assert.equal(
      await zip.file(manifest.entries[0].file).async("string"),
      "fixture-only",
    );
    assert.equal(manifest.entries[0].id, completed);
  } finally {
    await cleanupJob(archive.id);
  }
});
test("batch archive unpacks gallery zips instead of nesting them", async () => {
  const archive = await createBatchArchive({ jobIds: [gallery, completed] });
  try {
    const zip = await JSZip.loadAsync(
      await readFile(getDownloadFile(archive.id).path),
    );
    const names = Object.keys(zip.files);
    assert.ok(names.includes("01-图文集/image-001.jpg"));
    assert.ok(names.includes("02-sample.mp4"));
    assert.ok(!names.some((name) => name.endsWith(".zip")));
    assert.equal(
      await zip.file("01-图文集/image-001.jpg").async("string"),
      "pic-bytes",
    );
  } finally {
    await cleanupJob(archive.id);
  }
});
