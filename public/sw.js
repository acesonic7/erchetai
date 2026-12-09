// App-shell cache so the app opens without a connection.
// API calls are never cached here: the app keeps its own saved copy of the
// last departures and labels it clearly as "Offline".
const CACHE = 'stops-shell-v6';
const SHELL = [
  './', 'styles.css', 'app.js', 'i18n.js', 'map.js',
  'vendor/leaflet.js', 'vendor/leaflet.css',
  'icon.svg', 'icon-192.png', 'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/_vercel/')) return;
  // Network first, so a new version shows up immediately; cache when offline.
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./')))
  );
});
