"use strict";

// Rapfi asset persistence is owned exclusively by gomoku-engine-worker.js
// through IndexedDB. This worker must not maintain a second asset cache.
const ENGINE_ORIGIN = "https://quhppvskgbnvngqmlijj.supabase.co";
const ENGINE_PATH_PREFIX = "/storage/v1/object/public/gomoku-engine/";
const ENGINE_FILE_PATTERN = /^rapfi-single-simd128\.(?:js|wasm|data)$/;

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (!request || request.method !== "GET") return;
  let url;
  try { url = new URL(request.url); } catch (_) { return; }
  if (url.origin !== ENGINE_ORIGIN ||
      !url.pathname.startsWith(ENGINE_PATH_PREFIX) ||
      !ENGINE_FILE_PATTERN.test(url.pathname.slice(ENGINE_PATH_PREFIX.length))) return;

  // Network pass-through only. The engine worker handles persistent storage.
  event.respondWith(fetch(request));
});
