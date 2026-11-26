/* Each installed site owns only its scope's caches on this origin. */
importScripts('precache.js');
const base = new URL(self.registration.scope);
const ownPrefix = 'xunce@' + base.pathname;
const shellPrefix = ownPrefix + ':shell:';
const shell = shellPrefix + self.TRIP_SHELL.revision;
const dataCache = ownPrefix + ':data';
const href = (path) => new URL(path, base).href;
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(shell);
      await cache.addAll(self.TRIP_SHELL.files.map((path) => new Request(href(path), { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => n.startsWith(shellPrefix) && n !== shell).map((n) => caches.delete(n)),
      );
      await self.clients.claim();
    })(),
  );
});
async function freshData(request) {
  const response = await fetch(request, { cache: 'no-cache' });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const json = await response.clone().json();
  if (!Array.isArray(json.features) && !Array.isArray(json.countries)) throw new Error('Invalid city data');
  try {
    await (await caches.open(dataCache)).put(request, response.clone());
  } catch {
    /* reading online remains possible when disk is full */
  }
  return response;
}
function dataResponse(event) {
  const job = freshData(event.request);
  event.waitUntil(job.catch(() => {}));
  return (async () => {
    const saved = await (await caches.open(dataCache)).match(event.request);
    if (!saved) return job;
    const fallback = () => {
      const headers = new Headers(saved.headers);
      headers.delete('content-encoding');
      headers.delete('content-length');
      headers.set('X-Xunce-Data', 'cached');
      return new Response(saved.body, { status: saved.status, headers });
    };
    let timeout;
    try {
      return await Promise.race([
        job,
        new Promise((resolve) => {
          timeout = setTimeout(() => resolve(fallback()), 3500);
        }),
      ]);
    } catch {
      return fallback();
    } finally {
      clearTimeout(timeout);
    }
  })();
}
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== base.origin) return; // Let the browser honour the tile provider's HTTP cache.
  const dataPath = new URL('../data/', base).pathname;
  if (
    url.pathname.startsWith(dataPath) &&
    (/\.geojson$/.test(url.pathname) || url.pathname === dataPath + 'cities.json')
  ) {
    event.respondWith(
      request.headers.get('X-Xunce-Refresh') === '1' ? freshData(request) : dataResponse(event),
    );
    return;
  }
  if (!url.pathname.startsWith(base.pathname)) return;
  const relative = url.pathname.slice(base.pathname.length);
  const clean = relative || 'index.html';
  if (!self.TRIP_SHELL.files.includes(clean)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(shell);
      return (await cache.match(href(clean))) || fetch(request);
    })(),
  );
});
