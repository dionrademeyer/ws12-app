// Registers the service worker in production builds and tells the app when a new version is
// waiting. The learner chooses when to switch, so a half-filled form is never lost to a reload.
// A waiting version also takes over by itself once every WS12 tab is closed, and the worker
// loads pages from the network first, so nobody is kept on an old version.

type Listener = () => void

let waitingWorker: ServiceWorker | null = null
let reloadOnControllerChange = false
const listeners = new Set<Listener>()

function setWaiting(worker: ServiceWorker | null) {
  waitingWorker = worker
  listeners.forEach((listener) => listener())
}

export function subscribeToUpdate(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function updateIsReady(): boolean {
  return waitingWorker !== null
}

export function applyUpdate(): void {
  if (!waitingWorker) return
  reloadOnControllerChange = true
  waitingWorker.postMessage({ type: 'SKIP_WAITING' })
}

export function dismissUpdate(): void {
  setWaiting(null)
}

export async function registerServiceWorker(
  container: ServiceWorkerContainer,
  page: Pick<Document, 'addEventListener' | 'visibilityState'> = document,
  reload: () => void = () => window.location.reload(),
): Promise<void> {
  const registration = await container.register('/sw.js', { scope: '/', updateViaCache: 'none' })

  // Only a version that replaces a running one is an update; the very first install is not.
  const watch = (worker: ServiceWorker) => {
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && container.controller) setWaiting(worker)
    })
  }
  if (registration.waiting && container.controller) setWaiting(registration.waiting)
  if (registration.installing) watch(registration.installing)
  registration.addEventListener('updatefound', () => {
    if (registration.installing) watch(registration.installing)
  })

  container.addEventListener('controllerchange', () => {
    if (!reloadOnControllerChange) return
    reloadOnControllerChange = false
    reload()
  })

  // A learner may keep the app open for days, so look for a new version on every return to it.
  page.addEventListener('visibilitychange', () => {
    if (page.visibilityState === 'visible') registration.update().catch(() => undefined)
  })
}

export function resetUpdateStateForTests(): void {
  waitingWorker = null
  reloadOnControllerChange = false
  listeners.clear()
}
