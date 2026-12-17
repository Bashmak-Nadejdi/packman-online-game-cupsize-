// Сервис-воркер: кэширует файлы игры, чтобы офлайн-режим работал без интернета.
const CACHE = 'cupman-v3';
const FILES = [
  '/', '/index.html', '/css/style.css', '/manifest.webmanifest',
  '/shared/maps.js', '/shared/game.js',
  '/js/sprites.js', '/js/audio.js', '/js/render.js', '/js/net.js', '/js/app.js',
  '/fonts/press-start-2p-latin-400-normal.woff2', '/fonts/press-start-2p-cyrillic-400-normal.woff2',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Сначала сеть (чтобы обновления приходили сразу), при отсутствии сети — кэш.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname === '/ws') return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('/')))
  );
});
