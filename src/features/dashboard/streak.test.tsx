import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { AppError } from '../../data/errors'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'
import { weekdayIndex } from './days'
import { summary, task } from './testData'

function streakCard() {
  return screen.getByRole('heading', { name: 'Study streak' }).closest('section')!
}

const week = (...days: number[]) => Array.from({ length: 7 }, (_, index) => days.includes(index))

describe('streak card', () => {
  it('shows the streak, the week dots and a button that leads to the plan', async () => {
    const user = userEvent.setup()
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        // Wednesday 2 December, active Monday and Tuesday.
        getDashboardSummary: async () =>
          summary({
            today: '2026-12-02',
            streak: { current: 2, longest: 9, lastActiveOn: '2026-12-01', week: week(0, 1) },
          }),
      }),
    })
    expect(await screen.findByText('2-day streak!')).toBeInTheDocument()
    const card = streakCard()
    expect(within(card).getByText('Study today to keep your streak going.')).toBeInTheDocument()
    expect(within(card).getByText('Monday: studied')).toBeInTheDocument()
    expect(within(card).getByText('Tuesday: studied')).toBeInTheDocument()
    expect(within(card).getByText('Wednesday: no study, today')).toBeInTheDocument()
    expect(within(card).getByText('Best streak: 9 days')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Start studying' }))
    expect(screen.getByRole('heading', { name: "Today's Study Plan" })).toHaveFocus()
  })

  it('cheers when today already counts and links to Progress', async () => {
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () =>
          summary({
            streak: { current: 5, longest: 9, lastActiveOn: '2026-11-30', week: week(0) },
          }),
      }),
    })
    expect(await screen.findByText("You're on fire! Keep it up!")).toBeInTheDocument()
    expect(within(streakCard()).getByRole('link', { name: 'See my progress' })).toHaveAttribute(
      'href',
      '/app/progress',
    )
  })

  it.each([
    [0, 'Your first study session starts today.'],
    [6, 'Start a new streak today.'],
  ])('with no current streak and a best of %i says "%s"', async (longest, text) => {
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () =>
          summary({ streak: { current: 0, longest, lastActiveOn: null, week: week() } }),
      }),
    })
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(within(streakCard()).getByRole('button', { name: 'Start studying' })).toBeVisible()
  })

  it('celebrates a milestone from complete_study_task in a polite live region', async () => {
    const user = userEvent.setup()
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () => summary(),
        listTasks: async () => [task()],
        completeTask: async () => ({
          taskId: 'task-1',
          completedAt: '2026-11-30T08:00:00Z',
          streak: { current: 5, longest: 9, lastActiveOn: '2026-11-30' },
          milestone: 5,
          tasksToday: 1,
          tasksDoneToday: 1,
        }),
      }),
    })
    expect(await screen.findByText('4-day streak!')).toBeInTheDocument()
    await user.click(await screen.findByRole('checkbox', { name: /Past paper/ }))

    const message = await screen.findByText('5 days in a row! That is a milestone. Well done.')
    const live = message.closest('[aria-live]')
    expect(live).toHaveAttribute('aria-live', 'polite')
    // The pop animation only runs when the device does not ask for reduced motion.
    expect(message.parentElement?.className).toContain('motion-safe:animate-pop')
    const card = streakCard()
    expect(within(card).getByText('5-day streak!')).toBeInTheDocument()
    expect(within(card).getByText('Monday: studied, today')).toBeInTheDocument()

    await user.click(within(card).getByRole('button', { name: 'Close the milestone message' }))
    expect(screen.queryByText(/That is a milestone/)).not.toBeInTheDocument()
  })

  it('shows no celebration on a tick without a milestone', async () => {
    const user = userEvent.setup()
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () => summary(),
        listTasks: async () => [task()],
        completeTask: async () => ({
          taskId: 'task-1',
          completedAt: '2026-11-30T08:00:00Z',
          streak: { current: 4, longest: 9, lastActiveOn: '2026-11-30' },
          milestone: null,
          tasksToday: 1,
          tasksDoneToday: 1,
        }),
      }),
    })
    await user.click(await screen.findByRole('checkbox', { name: /Past paper/ }))
    expect(await screen.findByText('Nice. 1 of 1 done today.')).toBeInTheDocument()
    expect(screen.queryByText(/That is a milestone/)).not.toBeInTheDocument()
  })

  it('takes the milestone down when the task is unticked', async () => {
    const user = userEvent.setup()
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () => summary(),
        listTasks: async () => [task()],
        completeTask: async (_taskId, done) =>
          done
            ? {
                taskId: 'task-1',
                completedAt: '2026-11-30T08:00:00Z',
                streak: { current: 5, longest: 9, lastActiveOn: '2026-11-30' },
                milestone: 5,
                tasksToday: 1,
                tasksDoneToday: 1,
              }
            : {
                taskId: 'task-1',
                completedAt: null,
                streak: { current: 4, longest: 9, lastActiveOn: '2026-11-29' },
                milestone: null,
                tasksToday: 1,
                tasksDoneToday: 0,
              },
      }),
    })
    const checkbox = await screen.findByRole('checkbox', { name: /Past paper/ })
    await user.click(checkbox)
    expect(
      await screen.findByText('5 days in a row! That is a milestone. Well done.'),
    ).toBeInTheDocument()
    expect(within(streakCard()).getByText('5-day streak!')).toBeInTheDocument()

    await user.click(checkbox)
    expect(await within(streakCard()).findByText('4-day streak!')).toBeInTheDocument()
    expect(screen.queryByText(/That is a milestone/)).not.toBeInTheDocument()
    expect(within(streakCard()).getByText('Monday: no study, today')).toBeInTheDocument()
  })

  it('shows a retry when the summary fails', async () => {
    renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () => {
          throw new AppError('network')
        },
      }),
    })
    expect(await screen.findByText("We couldn't load your streak.")).toBeInTheDocument()
    expect(within(streakCard()).getByRole('button', { name: 'Try again' })).toBeVisible()
  })

  it('counts Monday as the first day of the week', () => {
    expect(weekdayIndex('2026-11-30')).toBe(0)
    expect(weekdayIndex('2026-12-06')).toBe(6)
  })
})
