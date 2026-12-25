import test from "node:test";
import assert from "node:assert/strict";
import { fileIdentity } from "../src/lib/file-identity.ts";

test("fileIdentity reuses the same key for the same File", () => {
  const file = new File(["pdf-one"], "merge.pdf", { type: "application/pdf" });
  const first = fileIdentity(file);
  assert.equal(fileIdentity(file), first);
  assert.match(first, /merge\.pdf/);
});

test("fileIdentity stays unique when crypto.randomUUID is missing", () => {
  const hadOwn = Object.prototype.hasOwnProperty.call(crypto, "randomUUID");
  const original = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
  Object.defineProperty(crypto, "randomUUID", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  try {
    assert.equal(typeof crypto.randomUUID, "undefined");
    const first = new File(["a"], "a.pdf", { type: "application/pdf" });
    const second = new File(["b"], "b.pdf", { type: "application/pdf" });
    const firstKey = fileIdentity(first);
    const secondKey = fileIdentity(second);
    assert.notEqual(firstKey, secondKey);
    assert.equal(fileIdentity(first), firstKey);
    assert.match(firstKey, /a\.pdf/);
    assert.match(secondKey, /b\.pdf/);
  } finally {
    if (hadOwn && original) Object.defineProperty(crypto, "randomUUID", original);
    else Reflect.deleteProperty(crypto, "randomUUID");
  }
});
