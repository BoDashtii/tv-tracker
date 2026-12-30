// Lets the app open without a connection: the newest copy of everything is used
// whenever the network answers, and the last saved copy when it doesn't. Artwork
// is left to the browser's own cache, which its servers let it keep for weeks.

const SHELL = 'tv-shell-1';
const DATA = 'tv-data-1'; // cleared on sign-out
// The views worth having offline. Search, sign-in and the live channel always need the server.
const SAVED = /^\/api\/(library|recs|upcoming|stats|shows\/\d+|movies\/tt\d+)$/;
const FILES = ['/', '/styles.css', '/app.js', '/manifest.webmanifest', '/fonts/bricolage.woff2', '/icons/icon.svg',
  ...['data', 'ui', 'tiles', 'watch', 'foryou', 'upcoming', 'library', 'search', 'you', 'sheet', 'signin'].map((f) => `/js/${f}.js`)];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  const keep = [SHELL, DATA];
  e.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith('tv-') && !keep.includes(n)).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

async function networkFirst(request, cacheName, key = request) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch (err) {
    const saved = await cache.match(key);
    if (!saved) throw err;
    const headers = new Headers(saved.headers);
    headers.set('X-From-Cache', '1');
    return new Response(saved.body, { status: saved.status, headers });
  }
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    if (SAVED.test(url.pathname)) e.respondWith(networkFirst(request, DATA));
    return;
  }
  e.respondWith(networkFirst(request, SHELL, request.mode === 'navigate' ? '/' : request));
});
