// Caches the app shell so manual SOS + SMS handoff open even with no data connection.
const C = 'artemis-v6';
const SHELL = ['/', '/index.html', '/styles.css', '/native.js', '/relay-cloud.js', '/ai.js', '/app.js', '/fonts/inter.woff2', '/vendor/qrcode.js', '/vendor/jsQR.js', '/icon.svg', '/manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // network first, cache fallback
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(C).then((c) => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then((m) => m || caches.match('/index.html'))));
});
