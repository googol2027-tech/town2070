import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import citizenHandler from "../api/citizen-d1.js";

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

const username = "testcitizen";
const password = "TOWN2070-test-password";
const salt = "0123456789abcdef0123456789abcdef";
const encoder = new TextEncoder();
const derived = await browserScrypt.scrypt(encoder.encode(password), encoder.encode(salt), 16384, 8, 1, 64);
const passwordHash = Array.from(derived, b => b.toString(16).padStart(2, "0")).join("");
const account = {
  id: "test-account-id",
  username,
  username_key: username,
  nickname: "Test Citizen",
  nickname_key: "test citizen",
  password_hash: "scrypt$16384$8$1$" + salt + "$" + passwordHash,
  status: "active",
  citizenship_type: "none",
  citizenship_issued_at: null,
  token_version: 1,
  created_at: new Date().toISOString(),
  avatar_data_url: null
};
const consumed = new Set();
const env = {
  ADMIN_SESSION_SECRET: "test-only-session-secret-at-least-32-characters-long",
  DB: {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              if (sql.startsWith("INSERT INTO citizen_auth_rate_limits")) {
                return { request_count: 1, window_started_at: params[2] };
              }
              if (sql.startsWith("SELECT id,status,password_hash FROM citizen_accounts")) {
                return !account.deleted && account.username_key === params[0] ? { id: account.id, status: account.status, password_hash: account.password_hash } : null;
              }
              if (sql.startsWith("SELECT id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at FROM citizen_accounts")) {
                return !account.deleted && account.id === params[0] ? { ...account } : null;
              }
              if (sql.startsWith("SELECT password_hash,username_key FROM citizen_accounts")) {
                return !account.deleted && account.id === params[0] ? { password_hash: account.password_hash, username_key: account.username_key } : null;
              }
              if (sql.startsWith("INSERT OR IGNORE INTO citizen_auth_rate_limits")) {
                const key = params[0];
                if (consumed.has(key)) return null;
                consumed.add(key);
                return { rate_key: key };
              }
              if (sql.startsWith("SELECT id,username,nickname,avatar_data_url,status,citizenship_type,citizenship_issued_at,token_version,created_at,password_hash FROM citizen_accounts")) {
                return account.id === params[0] && account.username_key === params[1] ? { ...account } : null;
              }
              throw new Error("Unexpected D1 first() query: " + sql);
            },
            async run() {
              if (sql.startsWith("UPDATE citizen_accounts SET password_hash=?,token_version=token_version+1")) {
                if (!account.deleted && account.id === params[2] && account.token_version === params[3]) {
                  account.password_hash = params[0]; account.token_version++;
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (sql.startsWith("UPDATE citizen_accounts SET password_hash=")) {
                if (account.password_hash === params[2]) account.password_hash = params[0];
                return { meta: { changes: 1 } };
              }
              if (sql.startsWith("DELETE FROM citizen_accounts")) {
                if (!account.deleted && account.id === params[0] && account.token_version === params[1]) {
                  account.deleted = true; return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (sql.startsWith("UPDATE citizen_accounts SET last_login_at=")) {
                return { meta: { changes: 1 } };
              }
              throw new Error("Unexpected D1 run() query: " + sql);
            }
          };
        }
      };
    }
  }
};

async function post(action, body, cookie = "") {
  const headers = { "content-type": "application/json", "CF-Connecting-IP": "192.0.2.10" };
  if (cookie) headers.Cookie = cookie;
  return citizenHandler(new Request("https://town2070.test/api/citizen?action=" + action, {
    method: "POST", headers, body: JSON.stringify(body)
  }), env);
}

const challengeResponse = await post("login-challenge", { username });
assert.equal(challengeResponse.status, 200);
const challenge = await challengeResponse.json();
assert.match(account.password_hash, /^scrypt-encrypted\$1\$/);
assert.equal(challenge.salt, salt);

async function makeProof(passwordToTry, challengeData = challenge) {
  const keyBytes = await browserScrypt.scrypt(encoder.encode(passwordToTry), encoder.encode(challengeData.salt), challengeData.N, challengeData.r, challengeData.p, challengeData.dkLen);
  const key = await webcrypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const message = "town2070-citizen-login-v1|" + challengeData.challenge + "|" + username;
  const signature = new Uint8Array(await webcrypto.subtle.sign("HMAC", key, encoder.encode(message)));
  return Array.from(signature, b => b.toString(16).padStart(2, "0")).join("");
}

const proof = await makeProof(password);
const loginResponse = await post("login", { username, challenge: challenge.challenge, proof });
assert.equal(loginResponse.status, 200, "valid existing password must authenticate");
const loginData = await loginResponse.json();
assert.equal(loginData.success, true);
assert.ok(loginResponse.headers.get("set-cookie"), "successful login must issue a session cookie");

const replayResponse = await post("login", { username, challenge: challenge.challenge, proof });
assert.equal(replayResponse.status, 401, "a challenge must be one-time");

process.stdout.write("Citizen login challenge, encrypted verifier, and replay protection: PASS\n");


const sessionCookie = loginResponse.headers.get("set-cookie").split(";")[0];
const changeChallenge = await (await post("login-challenge", { username })).json();
const currentProof = await makeProof(password, changeChallenge);
const nextPassword = "TOWN2070-new-test-password";
const nextSalt = "abcdef0123456789abcdef0123456789";
const nextVerifierBytes = await browserScrypt.scrypt(encoder.encode(nextPassword), encoder.encode(nextSalt), 16384, 8, 1, 64);
const nextVerifier = Array.from(nextVerifierBytes, b => b.toString(16).padStart(2, "0")).join("");
const changeResponse = await post("password-change", {
  challenge: changeChallenge.challenge, proof: currentProof,
  newPasswordSalt: nextSalt, newPasswordVerifier: nextVerifier
}, sessionCookie);
assert.equal(changeResponse.status, 200, "password change must verify the current password without server scrypt");
assert.equal(account.token_version, 2);
assert.match(account.password_hash, /^scrypt-encrypted\\$1\\$/);

const newLoginChallenge = await (await post("login-challenge", { username })).json();
const newPasswordProof = await makeProof(nextPassword, newLoginChallenge);
const newLoginResponse = await post("login", { username, challenge: newLoginChallenge.challenge, proof: newPasswordProof });
assert.equal(newLoginResponse.status, 200, "new password must authenticate after change");
const newSessionCookie = newLoginResponse.headers.get("set-cookie").split(";")[0];

const replayChallenge = await (await post("login-challenge", { username })).json();
const replayProof = await makeProof(nextPassword, replayChallenge);
const replayLogin = await post("login", { username, challenge: replayChallenge.challenge, proof: replayProof });
assert.equal(replayLogin.status, 200);
const crossActionReplay = await post("delete-account", { challenge: replayChallenge.challenge, proof: replayProof }, replayLogin.headers.get("set-cookie").split(";")[0]);
assert.equal(crossActionReplay.status, 401, "a login proof must not be replayable for account deletion");

const deleteChallenge = await (await post("login-challenge", { username })).json();
const deleteProof = await makeProof(nextPassword, deleteChallenge);
const deleteResponse = await post("delete-account", { challenge: deleteChallenge.challenge, proof: deleteProof }, newSessionCookie);
assert.equal(deleteResponse.status, 200, "account deletion must require and accept a fresh password proof");
assert.equal(account.deleted, true);

process.stdout.write("Citizen registration-compatible verifier, password change, delete proof, and cross-action replay protection: PASS\\n");
