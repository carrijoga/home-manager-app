// v7: cache estritamente same-origin e apenas assets estáticos + app shell (`/`).
// Nunca intercepta nem cacheia /api, /hubs, rotas de auth ou origens externas (cross-origin).
// Caches de versões anteriores (v6 e anteriores, que podiam conter cross-origin ou `?token=`)
// são removidos automaticamente no evento `activate`.
const CACHE_NAME = 'ninho-v7';
const RUNTIME_CACHE = 'ninho-runtime-v7';

// Chave única sob a qual o app shell (index.html) é guardado para uso offline.
const SHELL_CACHE_KEY = '/';

// Rotas cujas URLs carregam segredos de uso único ou pertencem ao fluxo de autenticação:
// nunca entram no Cache Storage.
const SENSITIVE_PATH_PREFIXES = [
  '/recovery-password',
  '/reset-password',
  '/verify-email',
  '/invite',
  '/auth',
  '/signin-google',
];

const STATIC_DESTINATIONS = new Set(['style', 'script', 'image', 'font', 'manifest']);
const STATIC_EXTENSION_RE =
  /\.(?:js|mjs|css|png|jpe?g|webp|svg|ico|gif|woff2?|ttf|eot|webmanifest)$/i;

function isSensitivePath(pathname) {
  const lower = pathname.toLowerCase();
  return SENSITIVE_PATH_PREFIXES.some((prefix) => {
    const base = prefix.replace(/\/$/, '');
    return lower === base || lower.startsWith(`${base}/`);
  });
}

function isApiOrHubPath(pathname) {
  const lower = pathname.toLowerCase();
  return (
    lower === '/api' ||
    lower.startsWith('/api/') ||
    lower === '/hubs' ||
    lower.startsWith('/hubs/') ||
    lower.includes('/negotiate')
  );
}

/** Navegação same-origin que pode atualizar o app shell em cache: sem query, fora das rotas sensíveis. */
function isCacheableNavigation(url) {
  return (
    url.origin === self.location.origin &&
    url.search === '' &&
    !isSensitivePath(url.pathname) &&
    !isApiOrHubPath(url.pathname)
  );
}

/** Asset estático same-origin elegível para runtime cache (nunca cross-origin, query ou auth/API). */
function isStaticSameOriginAsset(url, request) {
  if (url.origin !== self.location.origin) return false;
  if (url.search !== '') return false;
  if (isSensitivePath(url.pathname) || isApiOrHubPath(url.pathname)) return false;

  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.json'
  ) {
    return true;
  }

  return STATIC_DESTINATIONS.has(request.destination) || STATIC_EXTENSION_RE.test(url.pathname);
}

function isCacheableResponse(response) {
  return (
    response &&
    response.ok &&
    response.status === 200 &&
    (response.type === 'basic' || response.type === 'default')
  );
}

// Assets estáticos essenciais para cache durante a instalação (PWA App Shell + Clima 3D)
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
  '/logo.svg',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',

  // Ícones de clima 3D (precache completo das 38 camadas/imags em WebP para funcionamento offline)
  '/assets/icons/3d/weather/clear/full.webp',
  '/assets/icons/3d/weather/clear/disc.webp',
  '/assets/icons/3d/weather/clear/ray-00.webp',
  '/assets/icons/3d/weather/clear/ray-01.webp',
  '/assets/icons/3d/weather/clear/ray-02.webp',
  '/assets/icons/3d/weather/clear/ray-03.webp',
  '/assets/icons/3d/weather/clear/ray-04.webp',
  '/assets/icons/3d/weather/clear/ray-05.webp',
  '/assets/icons/3d/weather/clear/ray-06.webp',
  '/assets/icons/3d/weather/clear/ray-07.webp',
  '/assets/icons/3d/weather/clear/ray-08.webp',
  '/assets/icons/3d/weather/clear/ray-09.webp',
  '/assets/icons/3d/weather/clear/ray-10.webp',
  '/assets/icons/3d/weather/clear/ray-11.webp',
  '/assets/icons/3d/weather/cloudy/full.webp',
  '/assets/icons/3d/weather/cloudy/single.webp',
  '/assets/icons/3d/weather/partly-cloudy/full.webp',
  '/assets/icons/3d/weather/partly-cloudy/body.webp',
  '/assets/icons/3d/weather/partly-cloudy/ray-00.webp',
  '/assets/icons/3d/weather/partly-cloudy/ray-01.webp',
  '/assets/icons/3d/weather/partly-cloudy/ray-02.webp',
  '/assets/icons/3d/weather/partly-cloudy/ray-03.webp',
  '/assets/icons/3d/weather/partly-cloudy/ray-04.webp',
  '/assets/icons/3d/weather/rain/full.webp',
  '/assets/icons/3d/weather/rain/cloud.webp',
  '/assets/icons/3d/weather/rain/drop-00.webp',
  '/assets/icons/3d/weather/rain/drop-01.webp',
  '/assets/icons/3d/weather/rain/drop-02.webp',
  '/assets/icons/3d/weather/snow/full.webp',
  '/assets/icons/3d/weather/snow/cloud.webp',
  '/assets/icons/3d/weather/snow/flake-00.webp',
  '/assets/icons/3d/weather/snow/flake-01.webp',
  '/assets/icons/3d/weather/snow/flake-02.webp',
  '/assets/icons/3d/weather/thunderstorm/full.webp',
  '/assets/icons/3d/weather/thunderstorm/stormcloud.webp',
  '/assets/icons/3d/weather/thunderstorm/bolt.webp',
  '/assets/icons/3d/weather/thunderstorm/glow.webp',
  '/assets/icons/3d/weather/thunderstorm/hot.webp',
];

// Instalação do Service Worker
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

// Ativação do Service Worker: apaga qualquer cache que não pertença à versão atual
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME && cacheName !== RUNTIME_CACHE) {
              return caches.delete(cacheName);
            }
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// Estratégia de fetch: apenas GETs same-origin estáticos e navegações do app shell.
// Nenhum dado autenticado ou específico de usuário entra no Cache Storage.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignora protocolos não-HTTP(S)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  // A Cache API só suporta GET; métodos mutáveis vão direto para a rede
  if (request.method !== 'GET') {
    return;
  }

  // Nunca intercepta nem cacheia requisições cross-origin (API externa, CDN, Turnstile, fontes etc.)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Nunca intercepta requisições de API, SignalR Hubs ou endpoints de negociação
  if (isApiOrHubPath(url.pathname)) {
    return;
  }

  // Network-first para navegação da SPA. O HTML é guardado somente sob SHELL_CACHE_KEY e só a
  // partir de navegações sem query e fora das rotas sensíveis — URLs com `?token=` nunca viram
  // chave de cache.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheableResponse(response) && isCacheableNavigation(url)) {
            const responseClone = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => {
              cache.put(SHELL_CACHE_KEY, responseClone);
            });
          }
          return response;
        })
        .catch(() => caches.match(SHELL_CACHE_KEY))
    );
    return;
  }

  // Cache-first apenas para assets estáticos same-origin (sem query, fora de auth/API)
  if (isStaticSameOriginAsset(url, request)) {
    event.respondWith(
      caches
        .match(request)
        .then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          return fetch(request).then((response) => {
            if (isCacheableResponse(response)) {
              const responseClone = response.clone();
              caches.open(RUNTIME_CACHE).then((cache) => {
                cache.put(request, responseClone);
              });
            }
            return response;
          });
        })
        .catch(() => {
          // Fallback para quando estiver offline
          if (url.pathname.startsWith('/assets/icons/3d/weather/')) {
            const match = url.pathname.match(/\/assets\/icons\/3d\/weather\/([^/]+)/);
            if (match) {
              const iconName = match[1];
              return caches.match(`/assets/icons/3d/weather/${iconName}/full.webp`);
            }
          }
          if (request.destination === 'image') {
            return caches.match('/icons/icon-192x192.png');
          }
        })
    );
    return;
  }

  // Qualquer outra requisição GET same-origin não estática passa direto para a rede sem cache.
});
