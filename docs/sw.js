const CACHE_PREFIX = 'techdocs-';
const CACHE_VERSION = 'techdocs-20261208-060710';
const CACHE_NAME = `${CACHE_PREFIX}cache-${CACHE_VERSION}`;
const ACTIVE_CACHES = [CACHE_NAME];

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/favicon.svg',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './css/tokens.css',
  './css/layout.css',
  './css/components.css',
  './css/reader.css',
  './css/labs-ui.css',
  './css/mobile-ux.css',
  './js/main.js',
  './js/pwa-init.js',
  './data/shared-glossary.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(APP_SHELL_ASSETS.map((url) => cache.add(url))))
      .finally(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && !ACTIVE_CACHES.includes(key))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function getScopeRelativePath(requestUrl) {
  try {
    const url = new URL(requestUrl);
    const scopePath = new URL(self.registration.scope).pathname;
    if (url.pathname.startsWith(scopePath)) {
      return url.pathname.slice(scopePath.length).replace(/^\/+/, '');
    }
    return url.pathname.replace(/^\/+/, '');
  } catch {
    return '';
  }
}

function isNetworkFirstRequest(request, relPath) {
  if (request.mode === 'navigate') return true;
  if (relPath === '' || relPath === 'index.html') return true;
  if (relPath.endsWith('sources.json') || relPath.endsWith('manifest.json') || relPath.endsWith('manifest.webmanifest')) {
    return true;
  }
  if (relPath.startsWith('content/') || relPath.startsWith('data/')) return true;
  return false;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
    }
    return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
  }
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(event.request);

  const networkFetch = fetch(event.request)
    .then((response) => {
      if (response && response.ok && response.type === 'basic') {
        cache.put(event.request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(networkFetch);
    return cached;
  }

  const fresh = await networkFetch;
  return fresh || new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  let reqUrl;
  try {
    reqUrl = new URL(event.request.url);
  } catch {
    return;
  }

  if (reqUrl.origin !== self.location.origin) return;

  const relPath = getScopeRelativePath(event.request.url);
  if (isNetworkFirstRequest(event.request, relPath)) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  event.respondWith(staleWhileRevalidate(event));
});
