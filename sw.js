/* ==========================================================================
   GreenRoom Simulator - sw.js (service worker, must stay in the site's ROOT folder)
   Makes the game work offline after the first visit.
   - Code, styles and data: network first (so updates and maintenance mode
     always show up when you're online), cached copy when offline.
   - Queen photos and icons: cache first (they rarely change), saved as they are seen.
   - Google Fonts: served from cache, refreshed in the background.
   CHANGE VERSION below every release so players get the new files.
   ========================================================================== */
'use strict';

const VERSION = '0.5.0';
const CACHE = 'greenroom-' + VERSION;

const CORE = [
  './', 'index.html', 'manifest.webmanifest',
  'css/base.css', 'css/home.css', 'css/pages.css', 'css/setup.css', 'css/predefined.css',
  'css/episode.css', 'css/track-record.css', 'css/riggory.css', 'css/girl-groups.css', 'css/maintenance.css',
  'js/maintenance.js', 'js/data/queens.js', 'js/data/options.js', 'js/data/runway-themes.js',
  'js/data/lipsync-songs.js', 'js/data/group-names.js', 'js/navigation.js', 'js/setup.js', 'js/cast.js',
  'js/grx/grx-config.js', 'js/grx/grx-engine.js', 'js/dev.js', 'js/suggest.js', 'js/track-record.js',
  'js/episode.js', 'js/main.js', 'data/queens.json',
  'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  // One missing file must not break the install, so each is added on its own
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(CORE.map(function (url) { return cache.add(url).catch(function () {}); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('greenroom-') === 0 && k !== CACHE; })
                             .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function save(request, response) {
  if (response && (response.ok || response.type === 'opaque')) {
    const copy = response.clone();
    caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
  }
  return response;
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;                       // e.g. the suggestion form POST
  const url = new URL(request.url);

  // Google Fonts: cached copy now, fresh copy saved for next time
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(caches.match(request).then(function (hit) {
      const fresh = fetch(request).then(function (res) { return save(request, res); }).catch(function () { return hit; });
      return hit || fresh;
    }));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Photos and icons: cache first
  if (/\/(queens|icons)\//.test(url.pathname)) {
    event.respondWith(caches.match(request).then(function (hit) {
      return hit || fetch(request).then(function (res) { return save(request, res); });
    }));
    return;
  }

  // Everything else: network first, cached copy when offline
  event.respondWith(
    fetch(request).then(function (res) { return save(request, res); }).catch(function () {
      return caches.match(request, { ignoreSearch: true }).then(function (hit) {
        return hit || (request.mode === 'navigate' ? caches.match('index.html') : Response.error());
      });
    })
  );
});
