import test from "node:test";
import assert from "node:assert/strict";
import {
  MediaError,
  withMediaAccess,
  normalizeMediaError,
  downloadWithRefresh,
} from "../api/media-access.mjs";
import { createResolutionStore } from "../api/media-resolutions.mjs";

test("auto never uses an existing cookie when anonymous extraction succeeds", async () => {
  const attempts = [];
  const result = await withMediaAccess(
    async (mode) => {
      attempts.push(mode);
      return { access: mode };
    },
    { hasSavedCookies: true },
  );
  assert.deepEqual(attempts, ["guest"]);
  assert.equal(result.access, "guest");
});

test("auto falls back once to saved credentials for an upstream permission failure", async () => {
  const attempts = [];
  const result = await withMediaAccess(
    async (mode) => {
      attempts.push(mode);
      if (mode === "guest")
        throw Object.assign(new Error("fixture denial"), { statusCode: 403 });
      return "saved-session-result";
    },
    { hasSavedCookies: true },
  );
  assert.deepEqual(attempts, ["guest", "authenticated"]);
  assert.equal(result, "saved-session-result");
});

test("guest, authenticated and absent-cookie policies do not silently switch identities", async () => {
  for (const options of [
    { access: "guest", hasSavedCookies: true },
    { access: "auto", hasSavedCookies: false },
  ]) {
    const modes = [];
    await assert.rejects(
      withMediaAccess(async (mode) => {
        modes.push(mode);
        throw new MediaError("AUTH_REQUIRED");
      }, options),
      { code: "AUTH_REQUIRED" },
    );
    assert.deepEqual(modes, ["guest"]);
  }
  await assert.rejects(
    withMediaAccess(() => assert.fail("must not run without cookies"), {
      access: "authenticated",
      hasSavedCookies: false,
    }),
    { code: "AUTH_REQUIRED" },
  );
  const modes = [];
  await withMediaAccess(async (mode) => modes.push(mode), {
    access: "authenticated",
    hasSavedCookies: true,
  });
  assert.deepEqual(modes, ["authenticated"]);
  await assert.rejects(
    withMediaAccess(() => {}, { access: "invalid" }),
    /未知访问方式/,
  );
});

test("network failures, rate limits and cancellation never trigger a credential retry", async () => {
  for (const error of [
    new MediaError("NETWORK_ERROR"),
    new MediaError("RATE_LIMITED"),
    new DOMException("cancelled", "AbortError"),
  ]) {
    let attempts = 0;
    await assert.rejects(
      withMediaAccess(
        async () => {
          attempts++;
          throw error;
        },
        { hasSavedCookies: true },
      ),
    );
    assert.equal(attempts, 1);
  }
});

test("classification distinguishes 403, login, rate limits and network without leaking upstream text", () => {
  const cases = [
    ["HTTP Error 403: Forbidden", "ACCESS_DENIED"],
    ["Login required", "AUTH_REQUIRED"],
    ["HTTP Error 429: Too many requests", "RATE_LIMITED"],
    ["ECONNRESET", "NETWORK_ERROR"],
    ["EACCES: permission denied", "STORAGE_ERROR"],
    ["ENOSPC: disk full", "STORAGE_FULL"],
  ];
  for (const [raw, code] of cases) {
    const error = normalizeMediaError({
      stderr: `${raw} https://cdn.example/clip?token=fixture-private`,
    });
    assert.equal(error.code, code);
    assert.doesNotMatch(error.message, /fixture-private|https:/);
  }
});

test("expired media is re-extracted once instead of retrying the same URL", async () => {
  const downloads = [];
  let loads = 0,
    cleans = 0;
  const result = await downloadWithRefresh({
    initialMedia: { url: "expired" },
    loadMedia: async () => {
      loads++;
      return { url: "fresh" };
    },
    beforeRefresh: async () => {
      cleans++;
    },
    download: async (media) => {
      downloads.push(media.url);
      if (media.url === "expired")
        throw Object.assign(new Error("expired"), { statusCode: 410 });
      return "file-bytes";
    },
  });
  assert.equal(result, "file-bytes");
  assert.deepEqual(downloads, ["expired", "fresh"]);
  assert.equal(loads, 1);
  assert.equal(cleans, 1);
  let attempts = 0;
  await assert.rejects(
    downloadWithRefresh({
      initialMedia: {},
      loadMedia: async () => ({}),
      download: async () => {
        attempts++;
        throw Object.assign(new Error("denied"), { statusCode: 403 });
      },
    }),
  );
  assert.equal(attempts, 2);
});

test("non-expiry failures and aborted downloads do not refresh", async () => {
  for (const error of [
    new Error("disk failure"),
    new DOMException("cancelled", "AbortError"),
  ]) {
    await assert.rejects(
      downloadWithRefresh({
        initialMedia: {},
        loadMedia: async () => assert.fail("must not refresh"),
        download: async () => {
          throw error;
        },
      }),
    );
  }
});

test("resolution handles expire, bind source URLs, bound memory, and invalidate changed credentials", () => {
  let clock = 1000;
  const store = createResolutionStore({
    now: () => clock,
    ttlMs: 100,
    limit: 2,
  });
  const media = { videos: ["https://v.example/clip?signature=fixture"] };
  const entry = {
    sourceUrl: "https://www.douyin.com/video/123",
    platform: "douyin",
    access: "guest",
    media,
  };
  const first = store.put(entry);
  assert.doesNotMatch(JSON.stringify(first), /signature|videos/);
  assert.equal(
    store.get(first.resolutionId, "https://www.douyin.com/video/456"),
    null,
  );
  const loaded = store.get(first.resolutionId, entry.sourceUrl);
  loaded.media.videos[0] = "changed";
  assert.deepEqual(store.get(first.resolutionId, entry.sourceUrl).media, media);
  const auth = store.put({
    ...entry,
    access: "authenticated",
    revision: "old",
  });
  assert.ok(store.get(auth.resolutionId, entry.sourceUrl, "old"));
  assert.equal(store.get(auth.resolutionId, entry.sourceUrl, "new"), null);
  const deleted = store.put({
    ...entry,
    access: "authenticated",
    revision: "old",
  });
  assert.equal(store.get(deleted.resolutionId, entry.sourceUrl, null), null);
  store.put(entry);
  store.put(entry);
  assert.equal(store.get(first.resolutionId, entry.sourceUrl), null);
  const expiring = store.put(entry);
  clock = 1100;
  assert.equal(store.get(expiring.resolutionId, entry.sourceUrl), null);
});
