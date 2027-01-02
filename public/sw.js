// Here only to take over from the older version, which passed every request through itself and slowed all of them down.
// The browser's own cache does the work (vercel.json), and the game can be installed without a fetch handler
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
