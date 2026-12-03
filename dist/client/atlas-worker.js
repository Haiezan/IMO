"use strict";

const PREFIX = "math-atlas-offline-";
const CACHE = PREFIX + "v2";
const OFFLINE = "/atlas-offline.html";
const entries = ["/", "/index.html", "/oral", "/admin", "/login"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.add(new Request(OFFLINE, {cache: "reload"}));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.mode !== "navigate" || request.method !== "GET" ||
      url.origin !== self.location.origin || !entries.includes(url.pathname)) return;
  event.respondWith(fetch(request).catch(() => caches.match(OFFLINE, {cacheName: CACHE})));
});
