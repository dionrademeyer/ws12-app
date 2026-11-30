import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { App } from '../../app/App'
import { AppError } from '../../data/errors'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'

function tipCard() {
  return screen.getByRole('heading', { name: 'Tip of the Day' }).closest('section')!
}

const tip = {
  id: 'tip-1',
  text: 'Text from the tips table.',
  language: 'en' as const,
  contentId: null,
}

describe('tip of the day', () => {
  it('shows the approved tip with a link to more strategies', async () => {
    const { repository } = renderWithBackend('/app/dashboard', {
      repository: mockRepository({ getTipOfTheDay: async () => tip }),
    })
    expect(await screen.findByText('Text from the tips table.')).toHaveAttribute('lang', 'en')
    expect(repository.getTipOfTheDay).toHaveBeenCalledWith('en')
    const card = tipCard()
    expect(within(card).getByRole('link', { name: 'More strategies' })).toHaveAttribute(
      'href',
      '/app/strategies',
    )
    expect(within(card).queryByText('Demo tip')).not.toBeInTheDocument()
    expect(within(card).queryByText('Afrikaans coming soon')).not.toBeInTheDocument()
  })

  it('says Afrikaans is coming when an Afrikaans learner gets an English tip', async () => {
    window.localStorage.setItem('ws12.language', 'af')
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({ getTipOfTheDay: async () => tip }),
    })
    expect(await screen.findByText('Afrikaans kom binnekort')).toBeInTheDocument()
  })

  it('shows a neutral empty state when there is no approved tip', async () => {
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({ getTipOfTheDay: async () => null }),
    })
    expect(await screen.findByText('New tips are on the way.')).toBeInTheDocument()
    expect(within(tipCard()).queryByRole('link')).not.toBeInTheDocument()
  })

  it('shows a retry when the tip fails to load', async () => {
    let fail = true
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getTipOfTheDay: async () => {
          if (fail) throw new AppError('network')
          return tip
        },
      }),
    })
    expect(await screen.findByText("We couldn't load today's tip.")).toBeInTheDocument()
    fail = false
    await userEvent.setup().click(within(tipCard()).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Text from the tips table.')).toBeInTheDocument()
  })

  it('marks the demo tip as demo data and never as a tip from the book', async () => {
    window.sessionStorage.setItem('ws12.demo', 'on')
    render(<App initialPath="/app/dashboard" />)
    const text = await screen.findByText(/^Sample tip for the demo/)
    const card = tipCard()
    expect(within(card).getByText('Demo tip')).toBeInTheDocument()
    expect(text.textContent).not.toMatch(/Melvin|book/i)
  })
})
