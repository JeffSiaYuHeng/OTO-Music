/*
 * OTO Music service worker (v2) — Offline App Shell + Virtual 206 Range Audio Engine.
 *
 * Architecture:
 *   1. SHELL_CACHE (`oto-shell-v2`):
 *      - Navigation HTML (`/`): network-first with 4s timeout fallback, updating `/`
 *        whenever online so offline cold-boots always get the latest authenticated shell.
 *      - Static bundles (`/_next/static/*`, JS, CSS, fonts, icons): stale-while-revalidate.
 *   2. AUDIO_CACHE (`oto-offline-audio-v1`):
 *      - Populated explicitly by `lib/offline.ts` with FULL 200 OK audio Blobs keyed by
 *        canonical pathname (`/api/media/<encoded>.mp3`).
 *      - Intercepts `<audio>` requests (including iOS Safari `Range: bytes=0-1` probes
 *        and arbitrary scrubbing `Range: bytes=START-END`) and synthesizes zero-copy
 *        `206 Partial Content` responses via `blob.slice()` entirely offline!
 *   3. META_CACHE (`oto-offline-meta-v1`):
 *      - Cover art thumbnails (`/api/media/*?w=160|320|512`) and synced lyrics (`/api/lyrics?id=*`).
 */
const VERSION = 'v3';
const SHELL_CACHE = `oto-shell-${VERSION}`;
const AUDIO_CACHE = 'oto-offline-audio-v1';
const META_CACHE = 'oto-offline-meta-v1';
const KEEP_CACHES = new Set([SHELL_CACHE, AUDIO_CACHE, META_CACHE]);

const SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(SHELL_ASSETS.map((url) => cache.add(url))),
    ),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !KEEP_CACHES.has(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'WARM_SHELL' && Array.isArray(data.urls)) {
    event.waitUntil(
      caches.open(SHELL_CACHE).then((cache) =>
        Promise.allSettled(
          data.urls
            .filter((u) => typeof u === 'string' && u.startsWith('/'))
            .map(async (u) => {
              const existing = await cache.match(u);
              if (!existing) {
                const res = await fetch(u, { credentials: 'same-origin' });
                if (res.ok) await cache.put(u, res);
              }
            }),
        ),
      ),
    );
  }

  if (data.type === 'CLEAR_SHELL') {
    event.waitUntil(caches.delete(SHELL_CACHE));
  }

  if (data.type === 'CLEAR_OFFLINE_ALL') {
    event.waitUntil(
      Promise.all([
        caches.delete(AUDIO_CACHE),
        caches.delete(META_CACHE),
        caches.delete(SHELL_CACHE),
      ]),
    );
  }
});

/**
 * Build an HTTP 200 or 206 Partial Content response from a cached full audio Response.
 */
async function serveOfflineAudio(request, cachedResponse) {
  const blob = await cachedResponse.blob();
  const total = blob.size;
  const contentType = cachedResponse.headers.get('content-type') || 'audio/mpeg';
  const rangeHeader = request.headers.get('range');

  if (!rangeHeader) {
    return new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store',
        'X-Oto-Offline': '1',
      },
    });
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  let start = match[1] ? Number(match[1]) : 0;
  let end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;

  // Suffix range request: `bytes=-500`
  if (!match[1] && match[2]) {
    const suffixLen = Number(match[2]);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total || total === 0) {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` },
    });
  }

  const slice = blob.slice(start, end + 1, contentType);
  return new Response(slice, {
    status: 206,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(slice.size),
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store',
      'X-Oto-Offline': '1',
    },
  });
}

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Navigation timeout')), ms);
    fetch(request)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Allow explicit bypass when the offline manager itself is downloading the raw file from server
  if (url.searchParams.get('_oto_dl') === '1') return;

  // 1. Media routes: cover thumbnails (?w=...) and audio files (/api/media/*.mp3)
  if (url.pathname.startsWith('/api/media/')) {
    const widthParam = url.searchParams.get('w');
    if (widthParam) {
      // Cover thumbnail: serve from META_CACHE if present, else network
      const fmtParam = url.searchParams.get('fmt') === 'jpg' ? '&fmt=jpg' : '';
      const canonicalThumbKey = `${url.origin}${url.pathname}?w=${widthParam}${fmtParam}`;
      event.respondWith(
        (async () => {
          const cache = await caches.open(META_CACHE);
          const cached = await cache.match(canonicalThumbKey);
          if (cached) return cached;
          return fetch(request);
        })(),
      );
      return;
    }

    // Audio stream: check AUDIO_CACHE first; if locally stored, synthesize 200/206 slice!
    const canonicalAudioKey = `${url.origin}${url.pathname}`;
    event.respondWith(
      (async () => {
        try {
          const cache = await caches.open(AUDIO_CACHE);
          const cached = await cache.match(canonicalAudioKey);
          if (cached) {
            const res = await serveOfflineAudio(request, cached);
            if (res.status !== 416 || !navigator.onLine) return res;
          }
        } catch {
          // Fall through to live network if offline cache read fails
        }
        return fetch(request);
      })(),
    );
    return;
  }

  // 2. Synced lyrics (/api/lyrics?id=...): network-first when online, fallback to META_CACHE offline
  if (url.pathname === '/api/lyrics') {
    const songId = url.searchParams.get('id');
    if (songId) {
      const canonicalLyricsKey = `${url.origin}/api/lyrics?id=${encodeURIComponent(songId)}`;
      event.respondWith(
        (async () => {
          const cache = await caches.open(META_CACHE);
          try {
            const res = await fetch(request);
            if (res.ok) {
              await cache.put(canonicalLyricsKey, res.clone());
            }
            return res;
          } catch {
            const cached = await cache.match(canonicalLyricsKey);
            if (cached) return cached;
            return new Response(
              JSON.stringify({ synced: false, lines: [], plain: '', source: 'none' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
        })(),
      );
      return;
    }
  }

  // Never intercept other /api/* mutations or dynamic state endpoints
  if (url.pathname.startsWith('/api/')) return;

  // 3. Document Navigations: network-first (with 4s timeout) + refresh '/' shell cache
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const response = await fetchWithTimeout(request, 4000);
          if (response && response.ok && url.pathname === '/' && !url.searchParams.has('invite')) {
            await cache.put('/', response.clone());
          }
          return response;
        } catch {
          return (await cache.match('/')) ?? Response.error();
        }
      })(),
    );
    return;
  }

  // 4. Static assets (/_next/static/*, JS, CSS, fonts, icons, manifest): stale-while-revalidate
  if (
    url.pathname.startsWith('/_next/static/') ||
    /\.(?:js|css|woff2?|png|svg|ico|webmanifest)$/.test(url.pathname)
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response && response.ok) cache.put(request, response.clone());
            return response;
          })
          .catch(() => cached ?? Response.error());
        return cached ?? network;
      })(),
    );
  }
});
