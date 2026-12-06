/* Neon Pulse — Mustaqil Oflayn Service Worker (Games o'chirilsa ham ishlaydi) */
const CACHE = 'pulse-pwa-v2';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './i18n.js',
  './assets/tailwind.css',
  './assets/bg3d.js',
  './assets/snow.js',
  './assets/presence.js',
  './assets/demo-gate.js',
  './assets/install-ui.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => (k.startsWith('pulse-pwa-') || k.startsWith('neon-pulse-')) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((cached) => {
      const net = fetch(e.request).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      }).catch(() => null);
      if (cached) return cached;
      return net.then((res) => res || (e.request.mode === 'navigate' ? caches.match('./index.html') : new Response('', { status: 504 })));
    })
  );
});
