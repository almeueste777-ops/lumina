// Service worker Lumina: aplicația se deschide instant și fără internet.
// Fișierele aplicației se servesc din memoria versiunii curente (toate din aceeași versiune, niciodată amestecate).
// La fiecare publicare cresc V: telefonul descarcă versiunea nouă în fundal și o folosește la următoarea deschidere.
const V = 'lumina-2.0.0';
const ASSETS = ['./', 'index.html', 'style.css', 'app.js', 'db.js', 'tags.js', 'player.js', 'icons.js', 'studio.js', 'panel.js', 'lyrics.js', 'analysis.js', 'analysis-worker.js', 'pitch-worklet.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('lumina-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(V);
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
    if (hit) return hit;
    // ce nu e în pachet (ex. ecranele de pornire): din rețea, păstrat doar dacă e bun
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch {
      return new Response('Fără conexiune', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});
