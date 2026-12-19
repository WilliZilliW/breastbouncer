// Service worker: sovellus toimii myös ilman verkkoa, kun se on kerran avattu.
const VERSION = 'bb-v11';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'src/app.js', 'src/physics.js', 'src/render.js', 'src/detect.js', 'src/demo.js',
  'icons/icon-192.png', 'icons/icon-180.png',
];
// Tunnistusmallin tiedostot (CDN) tallennetaan välimuistiin ensimmäisellä käytöllä.
const RUNTIME_HOSTS = ['cdn.jsdelivr.net', 'storage.googleapis.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'bb-models').map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (RUNTIME_HOSTS.includes(url.hostname)) {
    // välimuisti ensin, versioidut mallitiedostot eivät muutu
    e.respondWith(caches.open('bb-models').then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin === location.origin) {
    // verkko ensin, jotta päivitykset näkyvät; offline-tilassa välimuisti
    e.respondWith(
      fetch(e.request)
        .then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return res; })
        .catch(() => caches.match(e.request, { ignoreSearch: true }))
    );
  }
});
