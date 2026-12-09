// Keeps Idea Pocket opening with no signal.
// Pages: network first, cache as fallback. App files and the speech library (jsDelivr): cache first,
// refreshed in the background. The speech model caches itself. Never touches the Claude API.
const CACHE = "idea-pocket-v7"; // v7: moved to /old/
const SHELL = ["./", "./index.html", "./whisper-worker.js", "./manifest.webmanifest", "./icon-180.png", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith("idea-pocket-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  const mine = url.origin === location.origin, lib = url.hostname === "cdn.jsdelivr.net";
  if (!mine && !lib) return;
  if (mine && /\/(app|pocket)\//.test(url.pathname)) return; // the new Pocket app looks after itself
  if (mine && req.mode === "navigate") {
    e.respondWith(fetch(req).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put("./index.html", copy)); return res;
    }).catch(() => caches.match("./index.html")));
    return;
  }
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)) } return res }).catch(() => hit);
    return hit || net;
  }));
});
