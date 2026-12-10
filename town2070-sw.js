"use strict";

const ENGINE_CACHE = "town2070-rapfi-engine-v1";
const ENGINE_ORIGIN = "https://quhppvskgbnvngqmlijj.supabase.co";
const ENGINE_FILES = new Set([
  "/storage/v1/object/public/gomoku-engine/rapfi-single-simd128.js",
  "/storage/v1/object/public/gomoku-engine/rapfi-single-simd128.wasm",
  "/storage/v1/object/public/gomoku-engine/rapfi-single-simd128.data"
]);

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(key => key.startsWith("town2070-rapfi-engine-") && key !== ENGINE_CACHE)
        .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== ENGINE_ORIGIN || !ENGINE_FILES.has(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(ENGINE_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;

    const response = await fetch(request);
    if (response.ok && response.status === 200 && response.type !== "opaque") {
      await cache.put(request, response.clone());
    }
    return response;
  })());
});
