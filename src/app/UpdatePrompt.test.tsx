import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '../i18n/I18nProvider'
import { registerServiceWorker, resetUpdateStateForTests } from '../pwa/serviceWorkerClient'
import { UpdatePrompt } from './UpdatePrompt'

async function waitingUpdate() {
  const waiting = Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn() })
  const registration = Object.assign(new EventTarget(), {
    installing: null,
    waiting,
    update: vi.fn(async () => undefined),
  })
  const container = Object.assign(new EventTarget(), {
    controller: {},
    register: vi.fn(async () => registration),
  })
  await act(() =>
    registerServiceWorker(container as unknown as ServiceWorkerContainer, document, vi.fn()),
  )
  return waiting
}

afterEach(() => {
  resetUpdateStateForTests()
  window.localStorage.clear()
})

describe('UpdatePrompt', () => {
  it('shows nothing until a new version is waiting', () => {
    const { container } = render(
      <I18nProvider>
        <UpdatePrompt />
      </I18nProvider>,
    )
    expect(container.querySelector('[aria-live="polite"]')).toBeEmptyDOMElement()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('offers the update and switches when the learner taps Update now', async () => {
    render(
      <I18nProvider>
        <UpdatePrompt />
      </I18nProvider>,
    )
    const waiting = await waitingUpdate()
    expect(screen.getByText('A new version of WS12 is ready.')).toBeInTheDocument()
    expect(document.activeElement).toBe(document.body)
    await userEvent.click(screen.getByRole('button', { name: 'Update now' }))
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('can be put off with Later', async () => {
    render(
      <I18nProvider>
        <UpdatePrompt />
      </I18nProvider>,
    )
    await waitingUpdate()
    await userEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(screen.queryByText('A new version of WS12 is ready.')).not.toBeInTheDocument()
  })

  it('speaks Afrikaans when the learner chose it', async () => {
    window.localStorage.setItem('ws12.language', 'af')
    render(
      <I18nProvider>
        <UpdatePrompt />
      </I18nProvider>,
    )
    await waitingUpdate()
    expect(screen.getByText("'n Nuwe weergawe van WS12 is gereed.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dateer nou op' })).toBeInTheDocument()
  })
})
