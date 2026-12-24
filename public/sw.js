const CACHE_VERSION = 'v9.3.0';
const CACHE_NAME = `musica-da-segunda-${CACHE_VERSION}`;

// cache.put rejette les 206 (requêtes Range audio/vidéo) : seules les 200 entières se mettent en cache.
const isCacheable = (response) => Boolean(response) && response.status === 200;
const SHELL_MANIFEST_URL = '/sw-assets.json';

const CORE_URLS = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.json',
  '/sw-assets.json',
  '/build-info.json',
  '/content/songs.json',
  '/images/Caipivara_transp-removebg-preview.png',
  '/icons/pwa/icon-192x192.png',
  '/icons/pwa/icon-512x512.png'
];

function normalizeUrl(url) {
  try {
    const parsed = new URL(url, self.location.origin);
    return parsed.origin === self.location.origin ? parsed.pathname : null;
  } catch {
    return null;
  }
}

async function loadShellAssetsManifest() {
  try {
    const response = await fetch(SHELL_MANIFEST_URL, { cache: 'no-store' });
    if (!response.ok) return [];

    const payload = await response.json();
    if (!Array.isArray(payload?.assets)) return [];

    return payload.assets.map((asset) => normalizeUrl(asset)).filter(Boolean);
  } catch {
    return [];
  }
}

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  const shellAssets = await loadShellAssetsManifest();
  const urlsToCache = [...new Set([...CORE_URLS, ...shellAssets])];

  await Promise.all(
    urlsToCache.map(async (url) => {
      try {
        await cache.add(url);
      } catch {
        // Keep install resilient if one asset fails.
      }
    })
  );
}

// ⚠️ PAS de `skipWaiting()` ici, et PAS de `clients.claim()` dans `activate`.
// Prendre le contrôle d'une page DÉJÀ en cours de chargement fait avorter par le
// navigateur toutes ses requêtes réseau en vol (net::ERR_ABORTED), y compris les
// appels Supabase → l'app bascule sur le catalogue statique et /karaoke affiche
// « Nenhuma música disponível para karaokê ». Le `controllerchange` déclenchait
// en plus un `location.reload()` (pwa-install.js) en plein chargement.
// Une nouvelle version reste donc en `waiting` jusqu'à ce que l'utilisateur
// accepte la bannière de mise à jour (message SKIP_WAITING ci-dessous) ou ferme
// tous ses onglets — comportement standard et sûr.
self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((cacheName) => cacheName !== CACHE_NAME)
            .map((cacheName) => caches.delete(cacheName))
        )
      ),
      self.registration.navigationPreload?.enable?.().catch(() => undefined)
    ])
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data?.type === 'PREPARE_OFFLINE') {
    event.waitUntil(prepareOffline());
  }
});

// ── App sans internet ───────────────────────────────────────────────────────────────
// Demandé par la page une fois le premier écran en place (src/lib/offlinePack.js). Ordre :
// le catalogue et ses letras, le code, la page d'accueil, puis les images. Interrompu
// (app fermée), il reprend à la visite suivante : seul ce qui manque est téléchargé.
const OFFLINE_PACK_URL = '/offline-pack.json';
const OFFLINE_SHELL_KEY = '/__offline-shell';
const OFFLINE_PARALLEL = 4;
let preparing = null;

function prepareOffline() {
  if (!preparing) {
    preparing = runPrepareOffline()
      .catch(() => undefined)
      .finally(() => { preparing = null; });
  }
  return preparing;
}

async function fetchWhole(url, init) {
  const response = await fetch(url, init);
  if (!isCacheable(response) || response.redirected) throw new Error(url);
  return response;
}

/** Télécharge ce qui manque. Vrai si tout est là. */
async function cacheMissing(cache, urls) {
  const queue = [...urls];
  let complete = true;
  await Promise.all(Array.from({ length: OFFLINE_PARALLEL }, async () => {
    while (queue.length) {
      const url = queue.shift();
      try {
        if (!(await cache.match(url))) await cache.put(url, await fetchWhole(url));
      } catch {
        complete = false;
      }
    }
  }));
  return complete;
}

async function runPrepareOffline() {
  const cache = await caches.open(CACHE_NAME);
  const pack = await (await fetchWhole(OFFLINE_PACK_URL, { cache: 'no-store' })).json();
  if (!Array.isArray(pack?.files) || !pack.files.length) return;

  await fetchWhole('/content/songs.json', { cache: 'no-cache' })
    .then((response) => cache.put('/content/songs.json', response))
    .catch(() => undefined);

  // La page gardée n'est remplacée que si TOUT son code est là : jamais une page qui
  // réclame des fichiers absents.
  if (await cacheMissing(cache, pack.files)) {
    const shell = await fetchWhole('/', { cache: 'no-cache' });
    const html = await shell.clone().text();
    const wanted = html.match(/\/assets\/[\w.-]+\.(?:js|css)/g) || [];
    if (wanted.length && wanted.every((url) => pack.files.includes(url))) {
      await cache.put(OFFLINE_SHELL_KEY, shell);
      await forgetOldFiles(cache, '/assets/', pack.files);
    }
  }
  await cacheMissing(cache, pack.images || []);
  await cacheMissing(cache, pack.posters || []);
  // Liste vide = images non générées à ce build : on garde les anciennes.
  if (pack.posters?.length) await forgetOldFiles(cache, '/offline/posters/', pack.posters);
}

/** Les versions précédentes ne s'accumulent pas sur le téléphone. */
async function forgetOldFiles(cache, prefix, keep) {
  const kept = new Set(keep);
  const old = (await cache.keys()).filter((request) => {
    const { pathname } = new URL(request.url);
    return pathname.startsWith(prefix) && !kept.has(pathname);
  });
  await Promise.all(old.map((request) => cache.delete(request)));
}

/** Page demandée sans réseau : l'app gardée, qui affiche elle-même la bonne page. */
async function offlinePage(request) {
  const cache = await caches.open(CACHE_NAME);
  const { pathname } = new URL(request.url);
  const appPage = !/^\/(?:admin|login)(?:\/|$)/.test(pathname) && !/\.\w+$/.test(pathname);
  return (
    (appPage && (await cache.match(OFFLINE_SHELL_KEY))) ||
    (await cache.match(request)) ||
    (await cache.match('/offline.html')) ||
    new Response('<h1>Offline</h1>', {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    })
  );
}

const YOUTUBE_IMAGE = /^\/vi(?:_webp)?\/([\w-]{11})\//;

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    // Image YouTube : le réseau d'abord ; s'il manque, la petite copie gardée. (Pas de
    // test de `navigator.onLine` : il peut rester vrai ici, réseau coupé.)
    const image = /(?:^|\.)ytimg\.com$|^img\.youtube\.com$/.test(url.hostname)
      ? YOUTUBE_IMAGE.exec(url.pathname)
      : null;
    if (image) {
      event.respondWith(
        fetch(request).catch(async () =>
          (await caches.match(`/offline/posters/${image[1]}.webp`)) || Response.error())
      );
    }
    return;
  }

  const pathname = url.pathname;
  const isStaticAsset = /\.(?:css|js|woff2?|png|jpg|jpeg|webp|svg|ico|json)$/i.test(pathname);
  const isSongPayload = pathname.startsWith('/content/');
  const isApiPayload = pathname.includes('/api/');
  const isImageRequest = request.destination === 'image';

  // HTML navigation: network-first with offline page fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const preloadResponse = await event.preloadResponse;
          // Une réponse `opaqueredirect` (navigation preload = redirect:'manual')
          // ne peut PAS être renvoyée à une navigation en mode redirect:'follow' :
          // le navigateur transforme ça en erreur réseau. GitHub Pages redirige
          // `/karaoke` → `/karaoke/`, donc le cas est courant → on ignore le
          // preload et on refait un fetch normal qui, lui, suit la redirection.
          if (preloadResponse && preloadResponse.type !== 'opaqueredirect' && !preloadResponse.redirected) {
            if (isCacheable(preloadResponse)) {
              const copy = preloadResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return preloadResponse;
          }
        } catch {
          // Ignore preload failures.
        }

        return fetch(request)
          .then((response) => {
            // `cache.put` rejette sur une réponse redirigée → on ne met en cache
            // que les réponses directes (le /karaoke → /karaoke/ est déjà suivi).
            if (isCacheable(response) && !response.redirected) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => offlinePage(request));
      })()
    );
    return;
  }

  // Images and cover assets: cache-first to keep the weekly experience visible offline.
  if (isImageRequest) {
    event.respondWith(
      caches.match(request).then(async (cached) => {
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (isCacheable(response)) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        } catch {
          return new Response('', { status: 503 });
        }
      })
    );
    return;
  }

  // Song metadata should stay fresh: network-first with cache fallback.
  if (isSongPayload) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheable(response)) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match(request)) || new Response('', { status: 503 });
        })
    );
    return;
  }

  // Build files (/assets/, content-hashed names) never change: the cache is enough.
  // GitHub Pages serves them with max-age=600 only, so revalidating them on every
  // visit meant one conditional request per chunk, competing with the first screen.
  if (pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(async (cached) => {
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (isCacheable(response)) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        } catch {
          return new Response('', { status: 503 });
        }
      })
    );
    return;
  }

  // Shell assets and other same-origin JSON: stale-while-revalidate.
  if (isStaticAsset || isApiPayload) {
    event.respondWith(
      caches.match(request).then(async (cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (isCacheable(response)) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached || new Response('', { status: 503 }));

        return cached || networkFetch;
      })
    );
    return;
  }

  // Other same-origin GET requests: network-first with cache fallback.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (isCacheable(response)) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(request)) || new Response('', { status: 503 });
      })
  );
});

self.addEventListener('push', (event) => {
  const defaultTitle = 'A Música da Segunda';
  const defaultBody = 'Nova musica disponivel. Toque para ouvir.';
  const defaultUrl = '/';

  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data?.text?.() || defaultBody };
  }

  const title = payload.title || defaultTitle;
  const body = payload.body || defaultBody;
  const url = payload.url || defaultUrl;
  const icon = payload.icon || '/icons/pwa/icon-192x192.png';
  const badge = payload.badge || '/icons/pwa/icon-72x72.png';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge,
      tag: payload.tag || 'new-song',
      renotify: true,
      data: { url }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client && client.url.includes(self.location.origin)) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
