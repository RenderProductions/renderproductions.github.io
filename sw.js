// The site as an app (manifest.webmanifest, the Android app in android/).
// Kept light on purpose: pages always come fresh from the site when there's a connection, so updates show up
// straight away. A copy of each page you open (and the shared style and scripts) is kept for when you're offline;
// a page you never opened shows /app/offline.html instead. Games, images and the bot's live feed are left alone.
// backstage/toddguts has its own worker (its scope is narrower, so it wins there).
const CACHE = 'rp-site-v1';
const CORE = ['/app/offline.html', '/style.css', '/rv.js', '/hub.js', '/life.js', '/favicon.ico', '/app/icons/icon-192.png'];
const SHARED = /^\/(style\.css|rv\.js|hub\.js|life\.js|holiday\.js|birthday\.js|inventory\.js|secrets\.js|face\/popup\.js)$/;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(CORE.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // only clear our own old copies; TODD.OS keeps its own cache
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('rp-site-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const page = req.mode === 'navigate';
  if (!page && !SHARED.test(url.pathname)) return;
  const key = url.pathname;   // ?v=... and ?app=1 don't make a separate copy
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
      return res;
    }).catch(() => caches.match(key).then((hit) => hit || (page ? caches.match('/app/offline.html') : Response.error())))
  );
});
