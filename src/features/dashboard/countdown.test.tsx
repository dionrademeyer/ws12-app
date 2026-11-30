import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { AppError } from '../../data/errors'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'
import { summary } from './testData'

function hero() {
  return screen.getByRole('heading', { level: 1 }).closest('section')!
}

describe('exam countdown', () => {
  it('shows the trial first with the finals as a smaller line', async () => {
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({ getDashboardSummary: async () => summary() }),
    })
    expect(await screen.findByText('266')).toBeInTheDocument()
    const section = hero()
    expect(within(section).getByRole('heading', { name: /Trial exams/ })).toBeInTheDocument()
    expect(within(section).getByText('days to go')).toBeInTheDocument()
    expect(within(section).getByText('Starts on 23 August 2027')).toBeInTheDocument()
    expect(within(section).getByText('Finals in 329 days')).toBeInTheDocument()
    expect(within(section).getByRole('link', { name: 'View my exam dates' })).toHaveAttribute(
      'href',
      '/app/profile',
    )
  })

  it('makes the finals the main number once the trial has passed', async () => {
    const final = { kind: 'final' as const, on: '2027-10-25', days: 1 }
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () => summary({ nextExam: final, finalExam: final }),
      }),
    })
    expect(await screen.findByRole('heading', { name: /Final exams/ })).toBeInTheDocument()
    expect(screen.getByText('day to go')).toBeInTheDocument()
    expect(screen.queryByText(/Finals in/)).not.toBeInTheDocument()
  })

  it('says start today on the exam day', async () => {
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () =>
          summary({ nextExam: { kind: 'trial', on: '2026-11-30', days: 0 } }),
      }),
    })
    expect(await screen.findByText('Start today')).toBeInTheDocument()
  })

  it('asks for the exam date when none is set and links to Profile', async () => {
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () => summary({ nextExam: null, finalExam: null }),
      }),
    })
    const section = (await screen.findByRole('heading', { name: 'Set your exam date' })).closest(
      'div',
    )!
    expect(within(section).getByRole('link', { name: 'Set my exam date' })).toHaveAttribute(
      'href',
      '/app/profile',
    )
  })

  it('shows a retry when the summary fails, and loads on retry', async () => {
    let fail = true
    const repository = mockRepository({
      getDashboardSummary: async () => {
        if (fail) throw new AppError('network')
        return summary()
      },
    })
    renderWithBackend('/app/dashboard', { repository })
    const alert = await screen.findByText("We couldn't load your countdown.")
    fail = false
    await userEvent
      .setup()
      .click(within(alert.closest('[role="alert"]')!).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('266')).toBeInTheDocument()
  })

  it('shows a loading state while the summary loads', async () => {
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({ getDashboardSummary: () => new Promise(() => undefined) }),
    })
    expect(await screen.findByRole('heading', { name: 'Hi Thabo' })).toBeInTheDocument()
    expect(within(hero()).getByRole('status')).toHaveTextContent('Loading')
  })
})
