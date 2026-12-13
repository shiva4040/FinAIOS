const CACHE_VERSION = 'finaios-shell-v5';
const SHELL_URLS = [
  '/',
  '/login',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests: network-first (2.5s timeout) so updates never serve stale HTML/missing JS chunks, instant offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached =
          (await cache.match('/index.html')) || (await cache.match(request));
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        try {
          const net = await fetch(request, { signal: controller.signal, cache: 'no-store' });
          clearTimeout(timer);
          if (net && net.ok) {
            cache.put('/index.html', net.clone()).catch(() => {});
          }
          return net;
        } catch {
          clearTimeout(timer);
          return cached || new Response('Offline', { status: 503 });
        }
      })
    );
    return;
  }

  // Hashed Vite assets & static icons: cache-first for instant reloads
  if (
    url.pathname.startsWith('/assets/') ||
    /\.(js|css|svg|png|jpg|jpeg|webp|woff2?|webmanifest)$/i.test(url.pathname)
  ) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const resp = await fetch(request);
        if (resp && resp.ok) {
          cache.put(request, resp.clone()).catch(() => {});
        }
        return resp;
      })
    );
  }
});
