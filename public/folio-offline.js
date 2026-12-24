const CACHE = 'folio-offline-v1';
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/offline-store/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      return await fetch(request);
    } catch {
      return (await cache.match(request.mode === 'navigate' ? '/' : url.pathname))
        || Response.error();
    }
  })());
});
