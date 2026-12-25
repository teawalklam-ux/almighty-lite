import test from "node:test";
import assert from "node:assert/strict";
import { finiteValueAsNumber } from "../src/lib/number-input.ts";
import { isAbortError, readApiJson } from "../src/lib/http.ts";

test("finiteValueAsNumber keeps a fallback for empty and NaN input", () => {
  assert.equal(finiteValueAsNumber(Number.NaN, 12), 12);
  assert.equal(finiteValueAsNumber(Number("abc"), 8), 8);
  assert.equal(finiteValueAsNumber(Number("240"), 12), 240);
  assert.equal(finiteValueAsNumber(0, 12), 0);
});

test("readApiJson checks status before treating the body as success", async () => {
  await assert.rejects(
    () =>
      readApiJson(
        new Response(JSON.stringify({ error: "Cookie 已失效" }), {
          status: 401,
        }),
      ),
    /Cookie 已失效/,
  );
  const payload = await readApiJson<{ ready: boolean }>(
    new Response(JSON.stringify({ ready: true }), { status: 200 }),
  );
  assert.equal(payload.ready, true);
});

test("isAbortError recognizes abort rejections", () => {
  const abort = new Error("aborted");
  abort.name = "AbortError";
  assert.equal(isAbortError(abort), true);
  assert.equal(isAbortError(new Error("network")), false);
});
