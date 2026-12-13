// Service worker Lumina: aplicația se deschide și fără internet.
// La fiecare publicare cresc V, ca telefoanele să ia fișierele noi.
const V = 'lumina-1.0.0';
const ASSETS = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'tags.js', 'player.js', 'icons.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Rețea întâi (cu revalidare, fără HTTP cache vechi), iar fără semnal — din memorie.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(V);
    const timeout = new Promise(r => setTimeout(() => r(null), 3000));
    const net = fetch(req, { cache: 'no-cache' }).then(res => {
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    const res = await Promise.race([net, timeout]);
    if (res) return res;
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
    return hit || (await net) || new Response('Fără conexiune', { status: 503 });
  })());
});
