import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '../../data/errors'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'
import { buildNextWinSnapshot } from './nextWinSnapshot'
import { summary, task } from './testData'

// Monday 30 November 2026, 10:00 in South Africa. Only Date is faked, so timers still run.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T08:00:00Z'))
})
afterEach(() => vi.useRealTimers())

function nextWin() {
  return screen.getByRole('heading', { name: 'Your Next Win' }).closest('section')!
}

async function findNextWin() {
  await screen.findByRole('heading', { name: 'Your Next Win' })
  return nextWin()
}

function setup(overrides: Parameters<typeof mockRepository>[0] = {}) {
  const repository = mockRepository({
    getDashboardSummary: async () => summary(),
    listTasks: async () => [task()],
    ...overrides,
  })
  return { user: userEvent.setup(), ...renderWithBackend('/app/dashboard', { repository }) }
}

describe('your next win', () => {
  it('asks for the exam date first and links to Profile', async () => {
    setup({ getDashboardSummary: async () => summary({ nextExam: null, finalExam: null }) })
    const link = await within(await findNextWin()).findByRole('link', {
      name: 'Add my exam dates',
    })
    expect(link).toHaveAttribute('href', '/app/profile')
    expect(within(nextWin()).getByText('Set your exam date')).toBeInTheDocument()
  })

  it('opens the add task form when there is no plan for today', async () => {
    const { user } = setup({ listTasks: async () => [] })
    const card = await findNextWin()
    expect(await within(card).findByText("Plan today's study")).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Plan today' }))
    expect(screen.getByRole('form', { name: 'Add a task for today' })).toBeInTheDocument()
    expect(screen.getByLabelText(/What will you do/)).toHaveFocus()
  })

  it('points to the next open task with the subject name and moves focus to the plan', async () => {
    const { user } = setup()
    const card = await findNextWin()
    expect(await within(card).findByText('Next up: Mathematics: Past paper')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Go to my plan' }))
    expect(screen.getByRole('heading', { name: "Today's Study Plan" })).toHaveFocus()
  })

  it('uses subject names in the learner language', async () => {
    window.localStorage.setItem('ws12.language', 'af')
    setup()
    const card = (await screen.findByRole('heading', { name: 'Jou Volgende Oorwinning' })).closest(
      'section',
    )!
    expect(await within(card).findByText('Volgende: Wiskunde: Past paper')).toBeInTheDocument()
  })

  it('moves on once the day is done', async () => {
    setup({ listTasks: async () => [task({ completedAt: '2026-11-30T07:00:00Z' })] })
    const card = await findNextWin()
    expect(await within(card).findByText("Today's plan is done")).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'See my progress' })).toHaveAttribute(
      'href',
      '/app/progress',
    )
  })

  it('updates as soon as a task is ticked', async () => {
    const { user } = setup({
      completeTask: async () => ({
        taskId: 'task-1',
        completedAt: '2026-11-30T08:00:00Z',
        streak: { current: 5, longest: 9, lastActiveOn: '2026-11-30' },
        milestone: null,
        tasksToday: 1,
        tasksDoneToday: 1,
      }),
    })
    const card = await findNextWin()
    await within(card).findByText('Next up: Mathematics: Past paper')
    await user.click(screen.getByRole('checkbox', { name: /Past paper/ }))
    expect(await within(card).findByText("Today's plan is done")).toBeInTheDocument()
  })

  it('shows the exam plan when an exam is within 30 days', async () => {
    setup({
      getDashboardSummary: async () =>
        summary({ nextExam: { kind: 'trial', on: '2026-12-10', days: 10 } }),
    })
    const card = await findNextWin()
    expect(await within(card).findByText('Your trial exams start in 10 days.')).toBeInTheDocument()
  })

  it('shows a retry when the data behind it fails', async () => {
    setup({
      listTasks: async () => {
        throw new AppError('network')
      },
    })
    const card = await findNextWin()
    expect(await within(card).findByText("We couldn't work out your next win.")).toBeInTheDocument()
  })
})

describe('next win snapshot', () => {
  const subjects = [
    {
      id: 'math',
      code: 'MATH',
      name: { en: 'Mathematics', af: 'Wiskunde' },
      targetMark: 70,
    },
  ]

  it('passes what the dashboard has and sensible empties for the rest', () => {
    const final = { kind: 'final' as const, on: '2027-10-25', days: 329 }
    const snapshot = buildNextWinSnapshot({
      now: new Date('2026-11-30T08:00:00Z'),
      summary: summary({ nextExam: final, finalExam: final }),
      tasks: [task({ subjectId: 'math' }), task({ id: 'task-2', subjectId: null, title: 'Plan' })],
      subjects,
      language: 'af',
      taskLabel: (subject, title) => `${subject}: ${title}`,
    })
    expect(snapshot.examDates).toEqual([{ kind: 'final', date: '2027-10-25' }])
    expect(snapshot.todayTasks).toEqual([
      { id: 'task-1', label: 'Wiskunde: Past paper', done: false, startsAt: '09:00' },
      { id: 'task-2', label: 'Plan', done: false, startsAt: '09:00' },
    ])
    expect(snapshot.lesson).toEqual({ season: 'none' })
    expect(snapshot.goals).toEqual([])
    expect(snapshot.subjects).toEqual([
      {
        code: 'MATH',
        name: 'Wiskunde',
        targetMark: 70,
        currentMark: null,
        recentMarks: [],
        lastPracticeOn: null,
      },
    ])
    expect(snapshot.streak).toEqual({ currentLength: 4, lastActiveOn: '2026-11-29' })
  })
})
