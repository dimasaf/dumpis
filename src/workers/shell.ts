/// <reference lib="webworker" />
export {}

declare const self: ServiceWorkerGlobalScope
declare const __SHELL__: { version: string; assets: Record<string, string> }
const { version, assets } = __SHELL__
const prefix = 'loosely-shell-'
const cacheName = prefix + version

async function install() {
  const cache = await caches.open(cacheName)
  await cache.addAll(
    Object.entries(assets).map(
      ([path, integrity]) =>
        new Request(path, {
          integrity,
          mode: 'same-origin',
          credentials: 'omit',
          redirect: 'error',
          cache: 'reload',
        }),
    ),
  )
}

async function activate() {
  // An update reaches activation only once the old worker has no clients left.
  for (const name of await caches.keys()) {
    if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name)
  }
  await self.clients.claim()
}

self.addEventListener('install', (event) => event.waitUntil(install()))
self.addEventListener('activate', (event) => event.waitUntil(activate()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  const path =
    request.mode === 'navigate' && ['/', '/capture', '/index.html'].includes(url.pathname)
      ? '/index.html'
      : url.pathname + url.search
  if (!Object.hasOwn(assets, path)) return
  event.respondWith(
    caches.match(path, { cacheName }).then((response) => response ?? fetch(request)),
  )
})

async function cachedVersion() {
  const cache = await caches.open(cacheName)
  const keys = new Set((await cache.keys()).map((request) => request.url))
  return Object.keys(assets).every((path) => keys.has(self.location.origin + path)) ? version : null
}

self.addEventListener('message', (event) => {
  if (event.data !== 'shell-version' || !event.ports[0]) return
  event.waitUntil(
    cachedVersion().then(
      (result) => event.ports[0].postMessage(result),
      () => event.ports[0].postMessage(null),
    ),
  )
})
