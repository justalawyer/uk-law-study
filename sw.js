/*
  sw.js: the service worker. It is what lets the app open with no connection.

  How it works:
    - When it is installed it stores the app's own files (the "shell") in a
      cache named after VERSION below.
    - After that, the app's files are served from that cache, so the app
      opens offline and opens fast.
    - Packs are NOT handled here. The page fetches packs/index.json and the
      packs fresh from the host and keeps them in its own database.

  IMPORTANT, when any file of the app changes: raise VERSION. That is how
  phones find out. The browser sees that this file changed, installs the new
  worker beside the old one, and the app then shows "Update available".
  If a file is added to or removed from the app, update SHELL as well.
*/

const VERSION = '2026.12.13';
const PREFIX = 'uk-law-study-shell-';
const CACHE = PREFIX + VERSION;

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/validate.js',
  'js/store.js',
  'js/schedule.js',
  'js/ui.js',
  'js/packs.js',
  'js/review.js',
  'js/views-study.js',
  'js/views-manage.js',
  'js/app.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

// Where packs live, as a path, so that requests for them can be left alone.
const PACKS_PATH = new URL('packs/', self.registration.scope).pathname;

self.addEventListener('install', (event) => {
  // "reload" makes the browser fetch each file from the host, not from its own HTTP cache.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
  );
});

self.addEventListener('activate', (event) => {
  // Remove the caches of older versions, then take charge of any open page.
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith(PREFIX) && key !== CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  // The page sends "activate" when the learner taps "Reload" on the update bar.
  if (event.data.type === 'activate') self.skipWaiting();
  // The page asks for the version to show it in Settings.
  if (event.data.type === 'version' && event.ports && event.ports[0]) event.ports[0].postMessage({ version: VERSION });
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(PACKS_PATH)) return;

  event.respondWith(
    caches.open(CACHE).then((cache) => cache.match(request, { ignoreSearch: true }).then((stored) => {
      if (stored) return stored;
      // Any page address inside the app gets the app itself.
      if (request.mode === 'navigate') return cache.match('index.html').then((page) => page || fetch(request));
      return fetch(request);
    }))
  );
});
