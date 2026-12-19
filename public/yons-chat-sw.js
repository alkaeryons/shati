'use strict';
/* Yons Chat failover cache: keeps the app shell so a stopped primary
   server can hand the user over to the Mujtamaai server copy. */
const CACHE = 'yons-chat-v14';
const FALLBACK_URL = 'https://own-chat-server.onrender.com/yons-chat.html?v=14&fallback=1';
const SHELL = [
  '/yons-chat.html?v=14',
  '/yons-chat.css?v=14',
  '/yons-chat.js?v=14',
  '/yons-chat.webmanifest?v=14',
  '/mujtamaai-icon-192.png',
  '/mujtamaai-icon-512.png'
];
const SHELL_PATHS = new Set(SHELL.map((p) => p.split('?')[0]));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('yons-chat-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !SHELL_PATHS.has(url.pathname)) return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
          return res;
        }
        return caches.match(event.request, { ignoreSearch: true })
          .then((cached) => cached || (event.request.mode === 'navigate' ? Response.redirect(FALLBACK_URL, 302) : res));
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true })
        .then((cached) => cached || (event.request.mode === 'navigate'
          ? Response.redirect(FALLBACK_URL, 302)
          : new Response('', { status: 504 }))))
  );
});
