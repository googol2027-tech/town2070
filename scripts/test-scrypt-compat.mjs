import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createHmac, scrypt as nodeScrypt } from "node:crypto";
import { promisify } from "node:util";

const source = await readFile(new URL("../scrypt-js.js", import.meta.url), "utf8");
const sandbox = {
  module: { exports: {} },
  exports: {},
  setTimeout,
  clearTimeout,
  setImmediate: (callback, ...args) => setTimeout(callback, 0, ...args),
  clearImmediate: clearTimeout
};
vm.runInNewContext(source, sandbox, { filename: "scrypt-js.js" });
const browserScrypt = sandbox.module.exports;
assert.equal(typeof browserScrypt.scrypt, "function");

const password = "TOWN2070-scrypt-compatibility-test";
const salt = "0123456789abcdef0123456789abcdef";
const encoder = new TextEncoder();
const derived = await browserScrypt.scrypt(
  encoder.encode(password),
  encoder.encode(salt),
  16384,
  8,
  1,
  64
);
const expected = await promisify(nodeScrypt)(password, salt, 64, {
  N: 16384,
  r: 8,
  p: 1
});
assert.deepEqual(Buffer.from(derived), expected, "browser scrypt output must match node:crypto scrypt");

const message = "town2070-citizen-login-v1|compatibility-challenge|testuser";
const browserKey = await crypto.subtle.importKey(
  "raw",
  derived,
  { name: "HMAC", hash: "SHA-256" },
  false,
  ["sign"]
);
const browserProof = Buffer.from(await crypto.subtle.sign("HMAC", browserKey, encoder.encode(message)));
const serverProof = createHmac("sha256", expected).update(message).digest();
assert.deepEqual(browserProof, serverProof, "browser HMAC proof must match server HMAC verification");

process.stdout.write("Browser scrypt and HMAC proof compatibility: PASS\n");
