/*
 * OTO Music service worker.
 *
 * Scope of caching is deliberately narrow. A music app is mostly large audio
 * streams and personal library data, and caching either is harmful:
 *   - audio is Range-requested; a cached 206 would break seeking
 *   - the library is per-user and changes on every download
 *
 * So this worker caches only the app shell (HTML/JS/CSS/icon) and leaves
 * everything with a Range header, /api/, or /api/media/ to the network.
 */
const VERSION = 'v1';
const SHELL_CACHE = `oto-shell-${VERSION}`;
const SHELL_ASSETS = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // addAll rejects if any single asset 404s, which would abort the install;
      // cache them individually so one missing icon cannot block the worker.
      Promise.allSettled(SHELL_ASSETS.map((url) => cache.add(url))),
    ),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never touch audio (Range), API responses, or the media stream.
  if (url.pathname.startsWith('/api/')) return;
  if (request.headers.has('range')) return;
  if (request.destination === 'audio' || request.destination === 'video') return;

  // Navigations: network first so a deploy is picked up immediately, with the
  // cached shell as the offline fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          return (await cache.match('/')) ?? Response.error();
        }
      })(),
    );
    return;
  }

  // Static assets: stale-while-revalidate. Fast, and self-healing on reload.
  if (/\.(?:js|css|woff2?|png|svg|webmanifest)$/.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone());
            return response;
          })
          .catch(() => cached ?? Response.error());
        return cached ?? network;
      })(),
    );
  }
});
