// MERAGLYM service worker (web builds only; the desktop app does not register it).
// It keeps the app installable and gives it a small offline cache:
//  - /_next/static/* (file names carry a content hash) is served cache-first;
//  - page loads go to the network, and fall back to /offline.html without one;
//  - /api/* and every non-GET request always go to the network and are never
//    stored, so job data and admin tokens never land in the cache.
const VERSION = "v2";
const CACHE = `meraglym-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = ["/icons/icon-192.png", "/icons/icon-512.png"];

// Cloudflare answers /offline.html with a redirect to /offline. A response that went
// through a redirect cannot answer a page navigation, so the offline page is stored
// as a fresh copy of the final response under OFFLINE_URL.
async function precache(cache) {
  await cache.addAll(PRECACHE);
  const response = await fetch(OFFLINE_URL);
  if (!response.ok) throw new Error(`offline page: HTTP ${response.status}`);
  await cache.put(OFFLINE_URL, new Response(await response.blob(), { headers: response.headers }));
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(precache).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("meraglym-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
  }
});
