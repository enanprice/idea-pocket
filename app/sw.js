// Pocket used to live at /idea-pocket/app/. This replaces the old offline helper there:
// it deletes only that old copy's saved files, switches itself off, and sends any open window to the new address.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.includes("/idea-pocket/app/")) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(new URL("../", self.registration.scope).href).catch(() => {});
})()));
