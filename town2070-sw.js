"use strict";

// Pass-through worker: replace the previous cache-first version so engine
// requests are no longer intercepted by Cache Storage.
self.addEventListener("install", event => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});
