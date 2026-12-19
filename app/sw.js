// Service worker: keeps the app shell on the phone so the app opens with no
// signal. It caches the shell only. Data lives in localStorage and the sync
// queue in store.js; requests to the Apps Script endpoint are never touched.
//
// BUMP CACHE_VERSION ON EVERY DEPLOY (it follows APP_VERSION in app.js).
// Cache-first means the phone keeps serving the old files until this string
// changes. Forget, and a shipped fix never reaches her phone.
const CACHE_VERSION = 'v1.2.0';
const CACHE = `nritya-shell-${CACHE_VERSION}`;

// Every file the app needs to start. A missing module here means the app
// cannot open offline.
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './store.js',
  './views.js',
  './forms.js',
  './message.js',
  './teachers.js',
  './calendar.js',
  './sessions.js',
  './fees.js',
  './format.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: 'reload' skips the HTTP cache, so a new version never stores
      // files the browser cached from the previous one.
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('nritya-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only same-origin GETs. The sync POST to script.google.com goes straight to the network.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Any page navigation (with or without #/route or ?query) gets the shell.
    if (req.mode === 'navigate') {
      return (await cache.match('./index.html')) || fetch(req);
    }
    return (await cache.match(req, { ignoreSearch: true })) || fetch(req);
  })());
});
