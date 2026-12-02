// Replaces the service worker installed by earlier versions. No fetch handler:
// every request goes to the website, including navigation after a connection loss.
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const priorCaches = (await caches.keys()).filter((name) =>
      /^workbox-(?:precache(?:-v\d+)?|runtime)-/.test(name) && name.endsWith('-' + scope),
    );
    await Promise.all(priorCaches.map((name) => caches.delete(name)));
    await self.clients.claim();
    const windows = await self.clients.matchAll({ type: 'window' });
    await self.registration.unregister();
    // Already-open cached studios must recheck their session at the website.
    await Promise.allSettled(windows.map((client) => client.navigate(client.url)));
  })());
});
