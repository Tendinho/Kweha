/* ============================================================
   Kweha — Service worker
   Permite instalar a aplicação e abrir o jogo sem rede.
   ============================================================ */

'use strict';

const CACHE_NAME = 'kweha-v30';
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
  '/css/motion.css',
  '/css/splash.css',
  '/css/login.css',
  '/css/menu-principal.css',
  '/css/menu-escolha.css',
  '/css/menu-jogo.css',
  '/css/online.css',
  '/css/opcoes.css',
  '/css/player-setup.css',
  '/css/winner-screen.css',
  '/js/audio.js',
  '/js/auth.js',
  '/js/confirm-modal.js',
  '/js/i18n.js',
  '/js/install.js',
  '/js/login.js',
  '/js/menu-escolha.js',
  '/js/menu-jogo.js',
  '/js/menu-principal.js',
  '/js/motion.js',
  '/js/online-game.js',
  '/js/opcoes.js',
  '/js/orientation.js',
  '/js/player-setup.js',
  '/js/splash.js',
  '/js/storage.js',
  '/js/theme.js',
  '/js/winner-screen.js',
  '/js/words.js',
  '/js/words-expansion.js',
  '/assets/vendor/peerjs.min.js',
  '/assets/icons/app-icon.svg',
  '/assets/icons/sprite.svg',
  '/assets/icons/favicon.ico',
  '/assets/icons/favicon-16x16.png',
  '/assets/icons/favicon-32x32.png',
  '/assets/icons/favicon-48x48.png',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/maskable-512.png',
  '/assets/icons/apple-touch-icon.png',
  '/assets/images/kweha-logo.png',
  '/assets/images/Facebook Circled.png',
  '/assets/images/youtube.png',
  '/assets/images/Instagram_500px.png',
  '/assets/images/download.png',
  '/assets/images/gear@High.png',
  '/assets/sounds/Select.mp3',
  '/assets/sounds/SFX - Lápis Escrevendo.mp3',
  '/assets/sounds/14- Sino Escola.mp3',
  '/assets/sounds/Es Tu Mesmo.mp3',
  '/assets/sounds/Ta picar (eiii).mp3',
  '/assets/sounds/Musica de Jogo.mp3'
];

const MEDIA_PATTERN = /\.(?:webm|mp4)$/i;

self.addEventListener('install', function (event) {
  event.waitUntil(
    (async function () {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(
        CORE_ASSETS.map(function (asset) {
          return cache.add(new Request(encodeURI(asset), { cache: 'reload' }));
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

/* Navegação vinda de dentro do próprio jogo (o Referer é uma
   página nossa). Esas navegações servem-se da cópia guardada —
   mudar de ecrã fica instantâneo, mesmo com o servidor do Render
   ainda a acordar — e a cópia é atualizada em segundo plano. */
function isInternalNavigation(request) {
  const raw = request.headers.get('referer');
  if (!raw) return false;

  try {
    return new URL(raw).origin === self.location.origin;
  } catch (error) {
    return false;
  }
}

async function navigationResponse(request) {
  const cache = await caches.open(CACHE_NAME);

  const network = fetch(request)
    .then(function (response) {
      // Redirecionamentos não se guardam: guardava-se a página de
      // destino por baixo do endereço pedido.
      if (response && response.ok && !response.redirected) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(function () {
      return null;
    });

  // Escrito à mão na barra de endereços (sem Referer interno):
  // rede primeiro — é aí que o servidor decide a cadeia de fluxo.
  if (isInternalNavigation(request)) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) {
      network.then(function () {});
      return cached;
    }
  }

  const response = await network;
  if (response) return response;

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
    event.respondWith(navigationResponse(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
