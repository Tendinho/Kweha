/* ============================================================
   Kweha — Service worker
   Permite instalar a aplicação e abrir o jogo sem rede.
   ============================================================ */

'use strict';

const CACHE_NAME = 'kweha-v7';
const CORE_ASSETS = [
  '/',
  '/login',
  '/menu',
  '/options',
  '/setup',
  '/categories',
  '/game',
  '/winner',
  '/manifest.webmanifest',
  '/css/main.css',
  '/css/theme.css',
  '/css/menu-principal.css',
  '/js/storage.js',
  '/js/i18n.js',
  '/js/theme.js',
  '/js/install.js',
  '/assets/icons/favicon.ico',
  '/assets/icons/favicon-16x16.png',
  '/assets/icons/favicon-32x32.png',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/maskable-512.png',
  '/assets/icons/apple-touch-icon.png'
];

const MEDIA_PATTERN = /\.(?:mp3|wav|ogg|webm|mp4)$/i;

self.addEventListener('install', function (event) {
  event.waitUntil(
    (async function () {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(
        CORE_ASSETS.map(function (asset) {
          return cache.add(new Request(asset, { cache: 'reload' }));
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(function (key) {
            return key !== CACHE_NAME;
          })
          .map(function (key) {
            return caches.delete(key);
          })
      );
      await self.clients.claim();
    })()
  );
});

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;

    const fallback =
      (await cache.match('/menu', { ignoreSearch: true })) ||
      (await cache.match('/', { ignoreSearch: true }));

    if (fallback) return fallback;

    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Kweha</title><body style="font-family:sans-serif;display:grid;place-items:center;min-height:100vh;background:#0b1024;color:#fff"><p>Sem ligação. Abre o Kweha novamente quando tiveres Internet.</p></body>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });

  const network = fetch(request)
    .then(function (response) {
      if (response && response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(function () {
      return null;
    });

  if (cached) return cached;

  const response = await network;
  if (response) return response;

  return new Response('', { status: 504, statusText: 'Sem ligação' });
}

self.addEventListener('fetch', function (event) {
  const request = event.request;

  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws/relay') return;
  if (url.pathname === '/sw.js') return;
  if (request.headers.get('range')) return;
  if (MEDIA_PATTERN.test(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
