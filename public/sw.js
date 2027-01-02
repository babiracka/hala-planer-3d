// Keeps what never changes under its address: built files, and models, map data and squares of ground with a version (?v=).
// Phones clear the browser's own cache soon, and without this they fetch the game anew. All else, index.html first of
// all, goes straight to the network, as if this file were not here: no stale build can come from it.
const CACHE = 'hala-files-v1';
const MAX_FILES = 160;
/** Far above any file of the game but one: not worth a copy of whatever else may turn up */
const MAX_BYTES = 12_000_000;

const isFixed = (url) => url.origin === self.location.origin
  && (url.pathname.startsWith('/assets/') || (url.searchParams.has('v') && /\.(glb|bin|json)$/.test(url.pathname)));

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith('hala-') && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

async function keep(request, response) {
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response);
    // In the order they came: the files of old builds go first
    const all = await cache.keys();
    await Promise.all(all.slice(0, Math.max(0, all.length - MAX_FILES)).map((r) => cache.delete(r)));
  } catch { /* the disk is full: the game runs without copies */ }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range') || !isFixed(new URL(request.url))) return;
  event.respondWith((async () => {
    const kept = await caches.open(CACHE).then((c) => c.match(request)).catch(() => undefined);
    if (kept) return kept;
    const response = await fetch(request);
    // A server without the file may answer with a page
    const fine = response.status === 200 && !response.headers.get('content-type')?.includes('text/html');
    if (fine && Number(response.headers.get('content-length') ?? 0) < MAX_BYTES) event.waitUntil(keep(request, response.clone()));
    return response;
  })());
});
