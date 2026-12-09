const CACHE_NAME = 'rentora-pro-v32';
const ASSETS = [
  './',
  './index.html',
  './VERSION',
  './css/style.css',
  './js/documents.js',
  './js/app.js',
  './manifest.json',
  './logo.png',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './favicon.ico',
  './icon.svg'
];

const CDN_CACHE_HOSTS = [
  'unpkg.com',
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  let reqUrl;
  try {
    reqUrl = new URL(event.request.url);
  } catch (e) {
    return;
  }

  // Never intercept local backend API or live FX/Gold market rate API calls
  if (reqUrl.pathname.includes('/api/')) return;
  if (
    reqUrl.hostname.includes('binance.com') ||
    reqUrl.hostname.includes('coinbase.com') ||
    reqUrl.hostname.includes('githubusercontent.com') ||
    reqUrl.pathname.includes('currency-api')
  ) {
    return;
  }

  // Offline caching for external Phosphor Icons & Google Fonts CDNs
  if (reqUrl.origin !== self.location.origin) {
    if (CDN_CACHE_HOSTS.some((h) => reqUrl.hostname.includes(h))) {
      event.respondWith(
        caches.match(event.request).then((cached) => {
          const netFetch = fetch(event.request)
            .then((res) => {
              if (res && (res.status === 200 || res.type === 'opaque')) {
                const clone = res.clone();
                caches.open(CACHE_NAME).then((c) => c.put(event.request, clone));
              }
              return res;
            })
            .catch(() => cached);
          return cached || netFetch;
        })
      );
    }
    return;
  }

  const path = reqUrl.pathname;
  const isAppCodeOrDoc =
    event.request.mode === 'navigate' ||
    path.endsWith('/') ||
    path.endsWith('.html') ||
    path.endsWith('.js') ||
    path.endsWith('.css') ||
    path.endsWith('.json') ||
    path.endsWith('/VERSION');

  // Network-First for HTML/JS/CSS/JSON/VERSION so updates apply immediately on first open
  if (isAppCodeOrDoc) {
    event.respondWith(
      fetch(event.request, { cache: 'no-cache' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        .catch(() =>
          caches.match(event.request).then((cached) => cached || caches.match('./index.html'))
        )
    );
    return;
  }

  // Stale-While-Revalidate for static icons/images
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return networkResponse;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
