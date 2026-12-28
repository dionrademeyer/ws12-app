// WS12 service worker. It keeps the app shell and the built static files, so the app opens on a
// slow or missing connection. It never stores Supabase, auth or edge function responses, or any
// other learner data (POPIA): only same-origin GET requests for files the build produced are
// cached. Everything else goes to the network untouched.
//
// The build prepends `self.__WS12_BUILD__` with the version and the file lists (see
// scripts/pwaPlugin.ts). Each version has its own cache, so a learner never mixes two versions.

const build = self.__WS12_BUILD__
const cachePrefix = 'ws12-'
const cacheName = `${cachePrefix}${build.version}`
const shellPage = '/index.html'
const offlinePage = '/offline.html'
const navigationTimeoutMs = 4000

// Supabase paths, in case the API is ever served from the app's own address.
const neverCachedPaths = [
  '/rest/v1/',
  '/auth/v1/',
  '/functions/v1/',
  '/storage/v1/',
  '/realtime/v1/',
  '/graphql/v1',
]

const knownFiles = new Set([...build.shell, ...build.lazy])

// 'network': not handled here at all. 'shell': a page load. 'static': a built file.
function cacheRuleFor(request) {
  if (request.method !== 'GET') return 'network'
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return 'network'
  if (request.headers.has('authorization') || request.headers.has('apikey')) return 'network'
  if (neverCachedPaths.some((path) => url.pathname.startsWith(path))) return 'network'
  if (url.pathname === '/sw.js') return 'network'
  if (request.mode === 'navigate') return 'shell'
  if (url.search !== '') return 'network'
  if (knownFiles.has(url.pathname) || url.pathname.startsWith('/assets/')) return 'static'
  return 'network'
}

function savingData() {
  return Boolean(self.navigator && self.navigator.connection && self.navigator.connection.saveData)
}

// Hashed files never change, so the browser's copy is fine; anything else is checked again.
function freshRequest(path) {
  return new Request(path, { cache: path.startsWith('/assets/') ? 'default' : 'no-cache' })
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await cache.addAll(build.shell.map(freshRequest))
      if (!savingData()) {
        await Promise.allSettled(build.lazy.map((path) => cache.add(freshRequest(path))))
      }
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(
        names
          .filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
          .map((name) => caches.delete(name)),
      )
      await self.clients.claim()
    })(),
  )
})

// The page asks for this when the learner taps "Update now".
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

async function fromCache(path) {
  const cache = await caches.open(cacheName)
  return cache.match(path)
}

// Page loads try the network first, so an online learner always gets the newest version. When
// the network fails or is too slow, the saved shell opens instead, then the offline page.
// Page responses are never stored.
async function openPage(request) {
  const network = fetch(request)
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), navigationTimeoutMs))
  try {
    const response = await Promise.race([network, timeout])
    if (response) return response
  } catch {
    // Offline: fall through to the saved shell.
  }
  const saved = (await fromCache(shellPage)) || (await fromCache(offlinePage))
  if (saved) return saved
  return network.catch(() => Response.error())
}

// Built files: the saved copy first, else the network. A file under /assets/ that is not saved
// yet (a screen opened for the first time) is saved after it loads.
async function openFile(request) {
  const url = new URL(request.url)
  const saved = await fromCache(url.pathname)
  if (saved) return saved
  const response = await fetch(request)
  if (response.ok && response.type === 'basic' && knownFiles.has(url.pathname)) {
    const cache = await caches.open(cacheName)
    await cache.put(url.pathname, response.clone())
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const rule = cacheRuleFor(event.request)
  if (rule === 'shell') event.respondWith(openPage(event.request))
  else if (rule === 'static') event.respondWith(openFile(event.request))
})
