// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import source from './service-worker.js?raw'

// Runs the real service worker source against an in-memory cache and a fake network, so the
// caching rules are tested as they ship.

const origin = 'https://app.winstrat12.co.za'
const supabase = 'https://ycuruksuyfkfgwysqcut.supabase.co'
const build = {
  version: 'test2',
  shell: [
    '/assets/index-abc.js',
    '/assets/index-abc.css',
    '/favicon.svg',
    '/index.html',
    '/offline.html',
  ],
  lazy: ['/assets/PlannerScreen-def.js'],
}

type Network = (url: string) => Promise<Response>

function pathOf(input: string | Request | { url: string }): string {
  const url = typeof input === 'string' ? input : input.url
  return new URL(url, origin).pathname
}

class FakeCache {
  readonly store = new Map<string, Response>()
  constructor(private readonly network: () => Network) {}
  async match(input: string | Request) {
    return this.store.get(pathOf(input))?.clone()
  }
  async put(input: string | Request, response: Response) {
    this.store.set(pathOf(input), response)
  }
  async add(input: string | Request) {
    const response = await this.network()(new URL(pathOf(input), origin).href)
    if (!response.ok) throw new TypeError(`Could not cache ${pathOf(input)}`)
    await this.put(input, response)
  }
  async addAll(inputs: (string | Request)[]) {
    for (const input of inputs) await this.add(input)
  }
}

class FakeCacheStorage {
  readonly named = new Map<string, FakeCache>()
  constructor(private readonly network: () => Network) {}
  async open(name: string) {
    if (!this.named.has(name)) this.named.set(name, new FakeCache(this.network))
    return this.named.get(name) as FakeCache
  }
  async keys() {
    return [...this.named.keys()]
  }
  async delete(name: string) {
    return this.named.delete(name)
  }
  storedPaths(): string[] {
    return [...this.named.values()].flatMap((cache) => [...cache.store.keys()]).sort()
  }
}

class WorkerRequest extends Request {
  constructor(input: string, init?: RequestInit) {
    super(new URL(input, origin), init)
  }
}

function ok(body: string): Response {
  const response = new Response(body, { status: 200 })
  Object.defineProperty(response, 'type', { value: 'basic' })
  return response
}

const online: Network = async (url) => ok(`network ${new URL(url).pathname}`)
const offline: Network = async () => {
  throw new TypeError('Failed to fetch')
}

interface FakeRequest {
  url: string
  method: string
  mode: string
  headers: Headers
}

function request(url: string, init: Partial<Omit<FakeRequest, 'url'>> = {}): FakeRequest {
  return {
    url: new URL(url, origin).href,
    method: init.method ?? 'GET',
    mode: init.mode ?? 'cors',
    headers: init.headers ?? new Headers(),
  }
}

function loadWorker(options: { saveData?: boolean; instantTimeout?: boolean } = {}) {
  let network: Network = online
  const fetched: string[] = []
  const listeners = new Map<string, (event: unknown) => void>()
  const caches = new FakeCacheStorage(() => network)
  const self = {
    __WS12_BUILD__: build,
    location: new URL(origin),
    navigator: { connection: { saveData: options.saveData ?? false } },
    clients: { claim: vi.fn(async () => undefined) },
    skipWaiting: vi.fn(),
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, listener),
  }
  const fetchFromNetwork = (input: FakeRequest | Request | string) => {
    const url = typeof input === 'string' ? new URL(input, origin).href : input.url
    fetched.push(url)
    return network(url)
  }
  const timer = options.instantTimeout
    ? (callback: () => void) => queueMicrotask(callback)
    : (callback: () => void, ms: number) => setTimeout(callback, ms)

  new Function('self', 'caches', 'fetch', 'Request', 'Response', 'setTimeout', source)(
    self,
    caches,
    fetchFromNetwork,
    WorkerRequest,
    Response,
    timer,
  )

  async function lifecycle(type: 'install' | 'activate') {
    let work: Promise<unknown> = Promise.resolve()
    listeners.get(type)?.({ waitUntil: (promise: Promise<unknown>) => (work = promise) })
    await work
  }

  async function fetchEvent(input: FakeRequest): Promise<Response | null> {
    let reply: Promise<Response> | null = null
    listeners.get('fetch')?.({
      request: input,
      respondWith: (response: Promise<Response>) => (reply = response),
    })
    return reply ? await reply : null
  }

  return {
    self,
    caches,
    fetched,
    lifecycle,
    fetchEvent,
    message: (data: unknown) => listeners.get('message')?.({ data }),
    setNetwork: (next: Network) => (network = next),
  }
}

async function installed(options?: Parameters<typeof loadWorker>[0]) {
  const worker = loadWorker(options)
  await worker.lifecycle('install')
  await worker.lifecycle('activate')
  worker.fetched.length = 0
  return worker
}

describe('service worker install and activate', () => {
  it('keeps the app shell and the screens in a cache for this version', async () => {
    const worker = loadWorker()
    await worker.lifecycle('install')
    expect([...worker.caches.named.keys()]).toEqual(['ws12-test2'])
    expect(worker.caches.storedPaths()).toEqual([...build.shell, ...build.lazy].sort())
  })

  it('keeps only the shell when the device is saving data', async () => {
    const worker = loadWorker({ saveData: true })
    await worker.lifecycle('install')
    expect(worker.caches.storedPaths()).toEqual([...build.shell].sort())
  })

  it('fails the install when a shell file cannot be fetched, so the old version stays', async () => {
    const worker = loadWorker()
    worker.setNetwork(async (url) =>
      url.endsWith('/index.html') ? new Response('', { status: 500 }) : ok('file'),
    )
    await expect(worker.lifecycle('install')).rejects.toThrow()
  })

  it('removes caches of older WS12 versions only, and takes control', async () => {
    const worker = loadWorker()
    await worker.caches.open('ws12-old1')
    await worker.caches.open('another-app')
    await worker.lifecycle('install')
    await worker.lifecycle('activate')
    expect([...worker.caches.named.keys()].sort()).toEqual(['another-app', 'ws12-test2'])
    expect(worker.self.clients.claim).toHaveBeenCalled()
  })

  it('switches to the new version only when the page asks', async () => {
    const worker = loadWorker()
    worker.message({ type: 'SOMETHING_ELSE' })
    expect(worker.self.skipWaiting).not.toHaveBeenCalled()
    worker.message({ type: 'SKIP_WAITING' })
    expect(worker.self.skipWaiting).toHaveBeenCalledTimes(1)
  })
})

describe('service worker never stores learner data', () => {
  it.each([
    ['a Supabase table read', request(`${supabase}/rest/v1/profiles?select=*`)],
    ['a Supabase session refresh', request(`${supabase}/auth/v1/token`, { method: 'POST' })],
    ['the AI gateway', request(`${supabase}/functions/v1/ai-gateway`, { method: 'POST' })],
    ['a library download', request(`${supabase}/storage/v1/object/sign/library/book.pdf`)],
    ['the Supabase API on the app address', request('/rest/v1/goals')],
    ['auth on the app address', request('/auth/v1/user')],
    ['an edge function on the app address', request('/functions/v1/tutor')],
    ['storage on the app address', request('/storage/v1/object/public/x.png')],
    [
      'a request with a token',
      request('/assets/index-abc.js', { headers: new Headers({ Authorization: 'Bearer x' }) }),
    ],
    [
      'a request with an API key',
      request('/assets/index-abc.js', { headers: new Headers({ apikey: 'x' }) }),
    ],
    ['a POST to the app', request('/assets/index-abc.js', { method: 'POST' })],
    ['a file with a query string', request('/assets/index-abc.js?user=1')],
    ['an unknown file', request('/data/learner.json')],
    ['the service worker itself', request('/sw.js')],
    ['another website', request('https://example.com/assets/index-abc.js')],
  ])('leaves %s to the network', async (_name, input) => {
    const worker = await installed()
    const before = worker.caches.storedPaths()
    expect(await worker.fetchEvent(input)).toBeNull()
    expect(worker.caches.storedPaths()).toEqual(before)
  })

  it('does not store pages it loads from the network', async () => {
    const worker = await installed()
    const before = worker.caches.storedPaths()
    const response = await worker.fetchEvent(request('/app/dashboard', { mode: 'navigate' }))
    expect(await response?.text()).toBe('network /app/dashboard')
    expect(worker.caches.storedPaths()).toEqual(before)
  })
})

describe('service worker offline shell', () => {
  it('opens the saved app shell for any page when offline', async () => {
    const worker = await installed()
    worker.setNetwork(offline)
    const response = await worker.fetchEvent(request('/app/planner', { mode: 'navigate' }))
    expect(await response?.text()).toBe('network /index.html')
  })

  it('opens the saved shell when the network is too slow', async () => {
    const worker = await installed({ instantTimeout: true })
    worker.setNetwork(() => new Promise<Response>(() => undefined))
    const response = await worker.fetchEvent(request('/app/dashboard', { mode: 'navigate' }))
    expect(await response?.text()).toBe('network /index.html')
  })

  it('shows the offline page when the shell is missing', async () => {
    const worker = await installed()
    ;(await worker.caches.open('ws12-test2')).store.delete('/index.html')
    worker.setNetwork(offline)
    const response = await worker.fetchEvent(request('/app/tutor', { mode: 'navigate' }))
    expect(await response?.text()).toBe('network /offline.html')
  })

  it('returns a network error when nothing is saved and there is no connection', async () => {
    const worker = loadWorker()
    worker.setNetwork(offline)
    const response = await worker.fetchEvent(request('/', { mode: 'navigate' }))
    expect(response?.type).toBe('error')
  })

  it('serves saved built files without using the network', async () => {
    const worker = await installed()
    worker.setNetwork(offline)
    const response = await worker.fetchEvent(request('/assets/index-abc.js'))
    expect(await response?.text()).toBe('network /assets/index-abc.js')
    expect(worker.fetched).toEqual([])
  })

  it('saves a listed screen file the first time it loads', async () => {
    const worker = await installed({ saveData: true })
    expect(worker.caches.storedPaths()).not.toContain('/assets/PlannerScreen-def.js')
    await worker.fetchEvent(request('/assets/PlannerScreen-def.js'))
    expect(worker.caches.storedPaths()).toContain('/assets/PlannerScreen-def.js')
  })

  it('does not save unlisted or failed files', async () => {
    const worker = await installed()
    const before = worker.caches.storedPaths()
    await worker.fetchEvent(request('/assets/from-a-newer-version.js'))
    worker.setNetwork(async () => new Response('missing', { status: 404 }))
    ;(await worker.caches.open('ws12-test2')).store.delete('/assets/PlannerScreen-def.js')
    await worker.fetchEvent(request('/assets/PlannerScreen-def.js'))
    expect(worker.caches.storedPaths()).toEqual(
      before.filter((path) => path !== '/assets/PlannerScreen-def.js'),
    )
  })
})
