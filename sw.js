// Drink Counter offline shell. After one online load, the app opens even with
// no signal at the bar. Network first (so a redeploy shows up on the next
// online launch), cache as the fallback, with a short timeout so a weak
// signal doesn't stall the launch. Only this app's files and caches.

const PREFIX = 'drink-counter-';
// v13 cache = brief r12 (the painted opening and its artwork in intro/). Each version's activation
// deletes the older drink-counter- caches, so no older app.js can be served
// offline again. The worker never touches localStorage (AC-18).
const CACHE = `${PREFIX}v13`;
const SHELL = [
  './',
  './style.css',
  './app.js',
  './glass.js',
  './intro.js',
  './status-line.js',
  './status-line.css',
  './fonts/dc-sans.woff2',
  './fonts/dc-display.woff2',
  './favicon.png',
  './intro/strips.webp',
  './intro/head.webp',
  ...['back', 'mid', 'fore'].flatMap((l) => [0, 1, 2, 3, 4].map((k) => `./intro/${l}${k}.webp`)),
];
const TIMEOUT_MS = 3500;
const scoped = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL.map(scoped)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Navigation preload lets the browser fetch the page itself while the
    // worker starts, with the page's own request headers.
    try { if (self.registration.navigationPreload) await self.registration.navigationPreload.enable(); } catch { /* optional */ }
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  event.respondWith(req.url.startsWith(scoped('./intro/')) ? artFirst(event) : networkFirst(event));
});

// The opening's artwork only changes with the cache version, so this version's
// saved copy is always the right one: no network wait before the show starts.
async function artFirst(event) {
  const cache = await caches.open(CACHE);
  return (await cache.match(event.request, { ignoreSearch: true })) || networkFirst(event);
}

async function networkFirst(event) {
  const req = event.request;
  const isPage = req.mode === 'navigate';
  const preload = isPage && event.preloadResponse ? event.preloadResponse : null;
  if (preload) event.waitUntil(preload.then(() => {}, () => {}));
  try {
    // no-cache: revalidate with the server (cheap 304s) instead of trusting
    // the HTTP cache, so a fresh deploy's code is what runs whenever online.
    const res = await withTimeout((async () => (preload && (await preload)) || fetch(req, isPage ? undefined : { cache: 'no-cache' }))(), TIMEOUT_MS);
    if (res && res.ok) {
      const copy = res.clone();
      event.waitUntil(caches.open(CACHE).then((c) => c.put(isPage ? scoped('./') : req, copy)).catch(() => {}));
    }
    return res;
  } catch {
    const cache = await caches.open(CACHE);
    const hit = (await cache.match(isPage ? scoped('./') : req, { ignoreSearch: true })) || (isPage ? null : await cache.match(req.url));
    return hit || Response.error();
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
