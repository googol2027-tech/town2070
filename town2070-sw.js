"use strict";

// Persistent, cache-first storage for the three immutable Rapfi engine assets.
// If Cache Storage is unavailable/full, fall back to the normal network request.
const ENGINE_ORIGIN = "https://quhppvskgbnvngqmlijj.supabase.co";
const ENGINE_PATH_PREFIX = "/storage/v1/object/public/gomoku-engine/";
const ENGINE_FILE_PATTERN = /^rapfi-single-simd128\\.(?:js|wasm|data)$/;
const CACHE_PREFIX = "town2070-rapfi-engine-";
const CACHE_NAME = CACHE_PREFIX + "v1";

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    // Remove only older caches created by this worker.
    const names = await caches.keys();
    await Promise.all(
      names
        .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
        .map(name => caches.delete(name))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (!request || request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }

  if (
    url.origin !== ENGINE_ORIGIN ||
    !url.pathname.startsWith(ENGINE_PATH_PREFIX) ||
    !ENGINE_FILE_PATTERN.test(url.pathname.slice(ENGINE_PATH_PREFIX.length))
  ) {
    return;
  }

  event.respondWith((async () => {
    let cache = null;

    try {
      cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request, {ignoreVary:true});
      if (cached) return cached;
    } catch (error) {
      // Cache read failures must never prevent the engine from loading.
      console.warn("Rapfi cache read skipped:", error);
    }

    const response = await fetch(request);

    // Store successful responses; opaque responses are also cacheable.
    // Await the write but swallow quota/storage errors and return the network
    // response so a cache failure cannot break the game.
    if (cache && response && (response.ok || response.type === "opaque")) {
      try {
        await cache.put(request, response.clone());
      } catch (error) {
        console.warn("Rapfi cache write skipped:", error);
      }
    }

    return response;
  })());
});
