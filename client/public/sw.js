const CACHE = 'krikbuzz-offline-v3';
const SHELL = [
  '/',
  '/match-centre',
  '/login',
  '/manifest.json',
  '/icon.svg',
  '/api/matches',
  '/api/matches/demo',
  '/api/matches/demo/balls?since=0',
  '/api/matches/demo-2',
  '/api/matches/demo-2/balls?since=0',
  '/api/matches/demo-3',
  '/api/matches/demo-3/balls?since=0',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/_next/')) return;

  // VAPID key must always come fresh from the server, never from an offline cache.
  if (url.pathname === '/api/push/key') return;
  const isApi = url.pathname.startsWith('/api/');
  const isPage = req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/match-centre' || url.pathname === '/login';
  const isStatic = /\.(js|css|svg|png|jpg|jpeg|webp|woff2?|ico)$/.test(url.pathname);
  if (!isApi && !isPage && !isStatic) return;

  // Network-first for pages and API so live data is fresh, with offline cache fallback.
  if (isApi || isPage) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          if (isPage) return caches.match('/match-centre') || caches.match('/');
          return new Response(JSON.stringify({ error: 'Offline', offline: true }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }),
    );
    return;
  }

  // Cache-first for static assets.
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    })),
  );
});

// Web Push notification for wickets (also used for local SW-shown alerts).
self.addEventListener('push', (event) => {
  let data = { title: 'WICKET!', body: 'A wicket just fell.', url: '/match-centre' };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {}
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag || 'krikbuzz-wicket',
      icon: '/icon.svg',
      badge: '/icon.svg',
      vibrate: data.vibrate || [200, 100, 200],
      data: { url: data.url || '/match-centre' },
      renotify: false,
    }),
  );
});

// Local notification triggered from the page when a wicket arrives over WebSocket.
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type !== 'SHOW_WICKET') return;
  event.waitUntil(
    self.registration.showNotification(data.title || 'WICKET!', {
      body: data.body || '',
      tag: data.tag || 'krikbuzz-wicket',
      icon: '/icon.svg',
      badge: '/icon.svg',
      vibrate: [200, 100, 200],
      data: { url: data.url || '/match-centre' },
      renotify: false,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/match-centre';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((c) => c.url.includes('/match-centre'));
      if (existing) return existing.focus();
      return self.clients.openWindow(url);
    }),
  );
});
