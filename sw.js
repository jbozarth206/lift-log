const CACHE = 'liftlog-v8-6';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './demos.js', './assets/demos/catalog.js',
  './foods-data.js', './foods.js', './food-import.js',
  './styles.css?v=86', './app.js?v=86', './demos.js?v=86', './assets/demos/catalog.js?v=86',
  './foods-data.js?v=86', './foods.js?v=86', './food-import.js?v=86',
  './mychart.js', './mychart.config.js', './mychart.js?v=86', './mychart.config.js?v=86', './manifest.webmanifest',
  './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png'];
// Form-demo frames (assets/demos/*.webp) are not precached. The fetch handler below
// runtime-caches them on first view so a gym with no signal still has the ones already opened.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network-first for same-origin so updates land when online; cache fallback offline.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // coach plan: always from the network, never cached (the app ignores it when offline)
  // OAuth redirect page: never serve a cached copy
  if (new URL(req.url).pathname.endsWith('/callback.html')) { e.respondWith(fetch(req, {cache: 'no-store'})); return; }
  if (new URL(req.url).pathname.endsWith('/plan.json')) { e.respondWith(fetch(req, {cache: 'no-store'})); return; }
  // tidy any caches an older worker re-created after we activated
  if (req.mode === 'navigate') caches.keys().then(keys => keys.filter(k => k !== CACHE).forEach(k => caches.delete(k)));
  e.respondWith(
    fetch(req, {cache: 'no-cache'}).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req, {ignoreSearch: true}).then(r => r || caches.match('./index.html')))
  );
});
