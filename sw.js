/* Cynthia Fast Foods: makes the website load fast on repeat visits and open without internet.
   Only the customer site is handled here. /admin, /app, /api and /download are left alone. */
const V = "cff-site-v4";
const CORE = ["/", "/favicon.svg", "/apple-touch-icon.png", "/site.webmanifest", "/icons/icon-192.png"];
const CDN = /^https:\/\/(unpkg\.com|res\.cloudinary\.com)\//;
const SKIP = /^\/(admin|app|api|download)(\/|$)/;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("cff-site-") && k !== V).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function put(key, res){
  if (res && (res.ok || res.type === "opaque")){ const copy = res.clone(); caches.open(V).then(c => c.put(key, copy)).catch(() => {}); }
  return res;
}

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);

  if (u.origin === location.origin){
    if (SKIP.test(u.pathname)) return;
    if (r.mode === "navigate"){
      // Fresh page from the network; if it's slow (over 3.5s) or offline, show the saved copy.
      e.respondWith((async () => {
        const net = fetch(r).then(res => put("/", res));
        const saved = await caches.match("/");
        if (!saved) return net;
        const slow = new Promise(res => setTimeout(() => res(saved), 3500));
        return Promise.race([net.catch(() => saved), slow]);
      })());
      return;
    }
    if (/\.(png|jpe?g|svg|webmanifest|woff2?|js)$/.test(u.pathname) && /^\/(vendor|fonts|icons)\/|\.(png|jpe?g|svg|webmanifest)$/.test(u.pathname)){
      e.respondWith(caches.match(r).then(m => m || fetch(r).then(res => put(r, res))));
    }
    return;
  }

  // Animation libraries and fonts: use the saved copy straight away, refresh it in the background.
  if (CDN.test(r.url)){
    e.respondWith(caches.match(r).then(m => {
      const net = fetch(r).then(res => put(r, res)).catch(() => m);
      return m || net;
    }));
  }
});
