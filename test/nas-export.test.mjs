import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";

const directory = await mkdtemp(join(tmpdir(), "allmighty-nas-"));
process.env.DATA_DIR = directory;
process.env.NAS_SMB_HOST = "nas-smb";
process.env.NAS_SMB_SHARE = "personal_folder";

const completed = randomUUID();
{
  const location = join(directory, "downloads", completed);
  await mkdir(location, { recursive: true });
  await writeFile(join(location, "sample.mp4"), "fixture-only");
  await writeFile(
    join(location, "job.json"),
    JSON.stringify({
      id: completed,
      state: "completed",
      platform: "douyin",
      preset: "best",
      progress: 100,
      filename: "sample.mp4",
      url: "https://www.douyin.com/video/1234567890123",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  );
}

const {
  AUTH_ERROR,
  assertExportAllowed,
  buildRemoteFolder,
  exportPersonalFolder,
  getSmbConfig,
  recordAuthFailure,
  resetExportRateLimitForTests,
  sanitizeNasUsername,
  uploadBundle,
} = await import("../api/nas-export.mjs");
const { cleanupJob } = await import("../api/jobs.mjs");

test.after(async () => {
  await cleanupJob(completed);
  await rm(directory, { recursive: true, force: true });
});

function mockSpawn({ code = 0, stderr = "", capture }) {
  return (command, args, options) => {
    const child = new EventEmitter();
    let stdinData = "";
    child.stdin = new Writable({
      write(chunk, encoding, callback) {
        stdinData += chunk.toString();
        callback();
      },
    });
    child.stdout = options?.stdio?.[1] === "ignore" ? null : Readable.from([]);
    child.stderr = {
      on(event, fn) {
        if (event === "data" && stderr) fn(stderr);
        return this;
      },
    };
    capture.command = command;
    capture.args = args;
    capture.calls = capture.calls || [];
    capture.calls.push(args);
    capture.stdio = options?.stdio;
    capture.env = options?.env;
    queueMicrotask(() => {
      capture.stdin = stdinData;
      child.emit("close", code);
    });
    return child;
  };
}

test("sanitizeNasUsername allows spaces and CJK but rejects path and percent", () => {
  assert.equal(sanitizeNasUsername(" Pat User "), "Pat User");
  assert.equal(sanitizeNasUsername("张老师"), "张老师");
  assert.throws(() => sanitizeNasUsername("a/b"), /用户名/);
  assert.throws(() => sanitizeNasUsername("user%pass"), /用户名/);
  assert.throws(() => sanitizeNasUsername(""), /用户名/);
  assert.throws(() => sanitizeNasUsername(".."), /用户名/);
});

test("buildRemoteFolder stays under 拾光导出 and uses a sanitized label", () => {
  const folder = buildRemoteFolder("../etc", new Date("2026-08-31T09:13:05Z"));
  assert.equal(folder, "拾光导出/etc-20260831-091305");
  assert.ok(!folder.includes(".."));
  assert.ok(!folder.includes("/etc/"));
});

test("SMB config comes from environment and not hardcoded hosts", () => {
  assert.deepEqual(getSmbConfig(), {
    host: "nas-smb",
    share: "personal_folder",
  });
});

test("uploadBundle passes the password only through PASSWD_FD", async () => {
  const capture = {};
  const localDir = join(directory, "bundle-upload");
  await mkdir(join(localDir, "01-pack"), { recursive: true });
  await writeFile(join(localDir, "manifest.json"), "{}\n");
  await writeFile(join(localDir, "01-pack", "image-001.jpg"), "img");
  await uploadBundle(
    {
      username: "demo",
      password: "super-secret-pass",
      localDir,
      remoteDir: "拾光导出/demo-20260831-171305",
    },
    { spawnFn: mockSpawn({ capture }) },
  );
  const argv = capture.args.join(" ");
  assert.equal(capture.command, "smbclient");
  assert.doesNotMatch(argv, /pw-fd|password/i);
  assert.match(argv, /put /);
  assert.doesNotMatch(argv, /mput/);
  assert.match(argv, /01-pack\/image-001.jpg/);
  assert.doesNotMatch(argv, /super-secret-pass/);
  assert.doesNotMatch(capture.args.join("\0"), /super-secret-pass/);
  assert.equal(capture.stdin.trim(), "super-secret-pass");
  assert.equal(capture.env.PASSWD_FD, "0");
  assert.doesNotMatch(JSON.stringify(capture.env), /super-secret-pass/);
  assert.deepEqual(capture.stdio, ["pipe", "ignore", "pipe"]);
  assert.match(argv, /\/\/nas-smb\/personal_folder/);
  assert.equal(capture.args.includes("-U"), true);
  assert.equal(capture.args[capture.args.indexOf("-U") + 1], "demo");
});

test("SMB logon failure returns a generic Chinese error without Samba text", async () => {
  const capture = {};
  await assert.rejects(
    uploadBundle(
      {
        username: "demo",
        password: "wrong-password",
        localDir: directory,
        remoteDir: "拾光导出/demo-20260831-171305",
      },
      {
        spawnFn: mockSpawn({
          code: 1,
          stderr: "NT_STATUS_LOGON_FAILURE wrong-password",
          capture,
        }),
      },
    ),
    (error) => {
      assert.equal(error.message, AUTH_ERROR);
      assert.doesNotMatch(error.message, /NT_STATUS/);
      assert.doesNotMatch(error.message, /wrong-password/);
      return true;
    },
  );
});

test("export rate limit blocks after repeated auth failures", () => {
  resetExportRateLimitForTests();
  for (let i = 0; i < 5; i++) recordAuthFailure("203.0.113.8");
  assert.throws(() => assertExportAllowed("203.0.113.8"), /稍后再试/);
  assert.doesNotThrow(() => assertExportAllowed("203.0.113.9"));
});

test("exportPersonalFolder writes a relative destination and never echoes secrets", async () => {
  const capture = {};
  const result = await exportPersonalFolder({
    jobIds: [completed],
    username: "demo",
    password: "session-secret",
    label: "示例创作者",
    ip: "203.0.113.10",
    spawnFn: mockSpawn({ capture }),
    now: new Date("2026-08-31T09:13:05Z"),
  });
  assert.equal(
    result.destination,
    "个人文件夹/拾光导出/示例创作者-20260831-091305/",
  );
  assert.equal(result.ok, true);
  assert.ok(!JSON.stringify(result).includes("session-secret"));
  assert.doesNotMatch(
    JSON.stringify(result),
    /[A-Za-z]:\\\\|\/home\/|\/volume/,
  );
  assert.doesNotMatch(capture.args.join(" "), /session-secret/);
  const stored = JSON.parse(
    await readFile(join(directory, "downloads", result.id, "job.json"), "utf8"),
  );
  assert.equal(stored.password, undefined);
  assert.doesNotMatch(JSON.stringify(stored), /session-secret/);
  await cleanupJob(result.id);
});

test("exportPersonalFolder requires credentials before touching SMB", async () => {
  await assert.rejects(
    exportPersonalFolder({
      jobIds: [completed],
      username: "demo",
      password: "",
      ip: "203.0.113.11",
    }),
    /密码/,
  );
});
