// Step 7: shows Twiceover's daily nudge, and opens Review when you tap it. Loaded by the app's main service worker.
self.addEventListener("push", event => {
  let p = {};
  try { p = event.data ? event.data.json() : {} } catch { p = { body: event.data ? event.data.text() : "" } }
  const scope = self.registration.scope;
  event.waitUntil(self.registration.showNotification(p.title || "Twiceover", {
    body: p.body || "", icon: scope + "icon-192.png", tag: "pocket-daily", data: { url: scope + "#" + (p.tab || "review") }
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = open.find(c => c.url.startsWith(self.registration.scope));
    if (app) { await app.focus(); app.postMessage({ pocket: "open", tab: url.split("#")[1] || "review" }); return }
    await self.clients.openWindow(url);
  })());
});
