// Service worker: guarda os arquivos do app para ele abrir sem internet (a coleção, nesse caso, vem da cópia
// salva no navegador e fica só para leitura; veja js/offline.js).
// Arquivos do próprio site: rede primeiro (o app atualizado chega na hora) e, sem rede, a cópia guardada.
// Biblioteca do Supabase no CDN: a URL tem a versão, então a cópia guardada vale até a versão mudar.
// O service worker busca o CDN com fetch, por isso a CSP do vercel.json libera cdn.jsdelivr.net em connect-src.
// Capas da IGDB: guardadas à parte (COVERS), as últimas MAX_COVERS vistas, para aparecerem também sem internet.
// O servidor de imagens da IGDB libera CORS, então a cópia é uma resposta normal (não opaca, que pesaria na cota);
// o fetch do service worker obedece ao connect-src da CSP, que por isso libera images.igdb.com.
// Capas do TheGamesDB (cdn.thegamesdb.net) e da SteamGridDB (cdn2.steamgriddb.com) não passam pelo service worker:
// os servidores delas não liberam CORS, e a cópia seria opaca (o navegador conta cada uma como vários MB na cota). Ficam no cache HTTP comum do navegador.
// O banco, a pesquisa na IGDB e o Analytics não passam pelo cache.
// Ao incluir um arquivo que o app carrega (módulo, fonte, ícone), acrescente-o em SHELL; um teste confere os módulos.
const CACHE = 'rey-app-v1';
const SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/favicon.svg',
  '/supabase-config.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon-maskable-512.png',
  '/icons/icon-monochrome-512.png',
  '/fonts/dm-sans-latin.woff2',
  '/fonts/dm-sans-latin-ext.woff2',
  '/fonts/manrope-latin.woff2',
  '/fonts/manrope-latin-ext.woff2',
  '/js/analytics.js',
  '/js/backup.js',
  '/js/covers.js',
  '/js/db.js',
  '/js/dialog.js',
  '/js/dom.js',
  '/js/format.js',
  '/js/gameye.js',
  '/js/icons.js',
  '/js/igdb.js',
  '/js/main.js',
  '/js/model.js',
  '/js/offline.js',
  '/js/platforms.js',
  '/js/render.js',
  '/js/selection.js',
  '/js/state.js',
  '/js/stats.js',
];
const SUPABASE_LIBRARY = /^https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[\d.]+\//;
const COVERS = 'rey-covers-v1';
const MAX_COVERS = 1000;
const IGDB_IMAGE = /^https:\/\/images\.igdb\.com\/igdb\/image\/upload\//;

self.addEventListener('install', (event) => {
  // cache: 'reload' evita copiar uma versão antiga que estivesse no cache HTTP do navegador.
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key !== COVERS).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true })
      || (request.mode === 'navigate' ? await cache.match('/index.html') : undefined);
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

// Capa: a cópia guardada, senão a rede (e guarda). Passando de MAX_COVERS, apaga as mais antigas.
async function coverFirst(request) {
  const cache = await caches.open(COVERS);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
  if (response.ok) {
    await cache.put(request.url, response.clone());
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_COVERS)).map((key) => cache.delete(key)));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/_vercel/')) return;
    event.respondWith(networkFirst(request));
  } else if (SUPABASE_LIBRARY.test(request.url)) {
    event.respondWith(cacheFirst(request));
  } else if (IGDB_IMAGE.test(request.url)) {
    event.respondWith(coverFirst(request));
  }
});
