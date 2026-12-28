import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applyUpdate,
  dismissUpdate,
  registerServiceWorker,
  resetUpdateStateForTests,
  subscribeToUpdate,
  updateIsReady,
} from './serviceWorkerClient'

class FakeWorker extends EventTarget {
  state = 'installing'
  postMessage = vi.fn()
  become(state: string) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null
  waiting: FakeWorker | null = null
  update = vi.fn(async () => undefined)
  startUpdate(worker: FakeWorker) {
    this.installing = worker
    this.dispatchEvent(new Event('updatefound'))
  }
}

function setUp(options: { controlled: boolean; waiting?: FakeWorker }) {
  const registration = new FakeRegistration()
  registration.waiting = options.waiting ?? null
  const container = Object.assign(new EventTarget(), {
    controller: options.controlled ? {} : null,
    register: vi.fn(async () => registration),
  })
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as const })
  const reload = vi.fn()
  return { registration, container, page, reload }
}

async function register(setup: ReturnType<typeof setUp>) {
  await registerServiceWorker(
    setup.container as unknown as ServiceWorkerContainer,
    setup.page as unknown as Document,
    setup.reload,
  )
}

afterEach(resetUpdateStateForTests)

describe('registerServiceWorker', () => {
  it('registers /sw.js for the whole app without the HTTP cache', async () => {
    const setup = setUp({ controlled: false })
    await register(setup)
    expect(setup.container.register).toHaveBeenCalledWith('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    })
  })

  it('does not offer an update on the very first install', async () => {
    const setup = setUp({ controlled: false })
    await register(setup)
    const worker = new FakeWorker()
    setup.registration.startUpdate(worker)
    worker.become('installed')
    expect(updateIsReady()).toBe(false)
  })

  it('offers an update when a new version installs over a running one', async () => {
    const setup = setUp({ controlled: true })
    const listener = vi.fn()
    subscribeToUpdate(listener)
    await register(setup)
    const worker = new FakeWorker()
    setup.registration.startUpdate(worker)
    expect(updateIsReady()).toBe(false)
    worker.become('installed')
    expect(updateIsReady()).toBe(true)
    expect(listener).toHaveBeenCalled()
  })

  it('offers an update that was already waiting when the app opened', async () => {
    const setup = setUp({ controlled: true, waiting: new FakeWorker() })
    await register(setup)
    expect(updateIsReady()).toBe(true)
  })

  it('switches and reloads once when the learner taps Update now', async () => {
    const waiting = new FakeWorker()
    const setup = setUp({ controlled: true, waiting })
    await register(setup)
    applyUpdate()
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    setup.container.dispatchEvent(new Event('controllerchange'))
    setup.container.dispatchEvent(new Event('controllerchange'))
    expect(setup.reload).toHaveBeenCalledTimes(1)
  })

  it('never reloads the page by itself', async () => {
    const setup = setUp({ controlled: true, waiting: new FakeWorker() })
    await register(setup)
    setup.container.dispatchEvent(new Event('controllerchange'))
    expect(setup.reload).not.toHaveBeenCalled()
  })

  it('hides the offer when the learner taps Later', async () => {
    const setup = setUp({ controlled: true, waiting: new FakeWorker() })
    await register(setup)
    dismissUpdate()
    expect(updateIsReady()).toBe(false)
  })

  it('looks for a new version whenever the learner comes back to the app', async () => {
    const setup = setUp({ controlled: true })
    await register(setup)
    setup.page.dispatchEvent(new Event('visibilitychange'))
    expect(setup.registration.update).toHaveBeenCalledTimes(1)
  })
})
