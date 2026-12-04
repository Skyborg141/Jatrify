// Jatrify service worker: makes the site installable, keeps it opening offline,
// and shows notifications when the app is closed.
const SHELL = "jatrify-shell-v1";
const CONFIG = "jatrify-config";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icons/icon-192.png"])).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("jatrify-shell") && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Pages: network first, so updates show straight away; fall back to the saved copy offline.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(SHELL).then((c) => c.put("/", copy)); return res; }).catch(() => caches.match("/")));
    return;
  }
  if (new URL(req.url).pathname.startsWith("/assets/")) {
    // Build files have unique names, so a saved copy is always right
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); return res; })));
  }
});

// The page tells us where the server is and which inbox is ours
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "push-config") {
    e.waitUntil(caches.open(CONFIG).then((c) => c.put("/push-config", new Response(JSON.stringify(e.data)))));
  }
});

async function readConfig() {
  const res = await (await caches.open(CONFIG)).match("/push-config");
  return res ? res.json() : null;
}

// Pushes carry no text; we fetch the latest messages from the server.
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let items = [];
    try {
      const cfg = await readConfig();
      if (cfg) items = await (await fetch(`${cfg.api}/push/inbox/${cfg.inbox}`)).json();
    } catch (err) { /* offline */ }
    if (!items.length) items = [{ title: "Jatrify", body: "You have a new update.", url: "/dashboard" }];
    await Promise.all(items.slice(-3).map((n) => self.registration.showNotification(n.title, {
      body: n.body, tag: n.tag || undefined, renotify: !!n.tag, data: { url: n.url || "/dashboard" },
      icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", vibrate: [120, 60, 120],
    })));
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/dashboard";
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); w.navigate(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});
