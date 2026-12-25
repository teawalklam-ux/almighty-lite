import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("electron wrapper starts a local server and packages desktop targets", async () => {
  const main = await readFile(new URL("../electron/main.mjs", import.meta.url), "utf8");
  const builder = await readFile(new URL("../electron-builder.yml", import.meta.url), "utf8");
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));

  assert.equal(pkg.name, "almighty-lite");
  assert.equal(pkg.main, "electron/main.mjs");
  assert.equal(pkg.scripts.start, "node server.mjs");
  assert.match(main, /127\.0\.0\.1/);
  assert.match(main, /app\.getPath\("userData"\)/);
  assert.match(main, /findOpenPort/);
  assert.match(main, /ELECTRON_RUN_AS_NODE/);
  assert.match(builder, /nsis/);
  assert.match(builder, /dmg/);
  assert.match(builder, /arm64/);
  assert.match(builder, /identity: null/);
});
