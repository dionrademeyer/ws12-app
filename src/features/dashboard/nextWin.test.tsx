import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '../../data/errors'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'
import type { ProgressSummary } from '../../data/progress'
import { resetTrackedOnce } from '../../data/useTrack'
import { buildNextWinSnapshot } from './nextWinSnapshot'
import { summary, task } from './testData'

// Monday 30 November 2026, 10:00 in South Africa. Only Date is faked, so timers still run.
beforeEach(() => {
  resetTrackedOnce()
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
  return {
    user: userEvent.setup(),
    ...renderWithBackend('/app/dashboard', { repository }),
  }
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

  it('shows the exam plan when an exam is within 30 days and still works without progress', async () => {
    setup({
      getDashboardSummary: async () =>
        summary({ nextExam: { kind: 'trial', on: '2026-12-10', days: 10 } }),
      getProgress: async () => {
        throw new AppError('network')
      },
    })
    const card = await findNextWin()
    expect(await within(card).findByText('Your trial exams start in 10 days.')).toBeInTheDocument()
  })

  it('puts a weak subject first when an exam is close and opens the Planner with it', async () => {
    const { user, repository } = setup({
      getDashboardSummary: async () =>
        summary({ nextExam: { kind: 'trial', on: '2026-12-10', days: 10 } }),
    })
    const card = await findNextWin()
    expect(
      await within(card).findByText('Start a 20-minute Physical Sciences session'),
    ).toBeInTheDocument()
    const link = within(card).getByRole('link', { name: 'Start the session' })
    expect(link).toHaveAttribute('href', '/app/planner?subject=demo-subject-phsc')
    await vi.waitFor(() =>
      expect(repository.trackEvent).toHaveBeenCalledWith({
        name: 'next_win_shown',
        props: { rule_code: 'subject_practice' },
      }),
    )
    await user.click(link)
    expect(repository.trackEvent).toHaveBeenCalledWith({
      name: 'next_win_acted',
      props: { rule_code: 'subject_practice' },
    })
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
      progress: null,
      goals: null,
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
        id: 'math',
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

  it('adds marks, activity per subject and goals behind schedule for Next Win v2', () => {
    const snapshot = buildNextWinSnapshot({
      now: new Date('2027-03-10T08:00:00Z'),
      summary: summary(),
      tasks: [],
      subjects,
      language: 'en',
      progress: {
        subjects: [
          {
            subjectId: 'math',
            targetMark: 70,
            currentMark: 50,
            recentMarks: [55, 58],
            markCount: 2,
            lastPracticeOn: '2027-03-01',
            minutesThisWeek: 20,
            minutesLastWeek: 90,
          },
        ],
      } as ProgressSummary,
      goals: [
        {
          id: 'goal-1',
          type: 'study',
          subjectId: null,
          title: 'Ten sessions',
          currentValue: 2,
          targetValue: 10,
          deadline: '2027-03-20',
          status: 'active',
          createdOn: '2027-02-20',
        },
        {
          id: 'goal-2',
          type: 'study',
          subjectId: null,
          title: 'No deadline',
          currentValue: 2,
          targetValue: 10,
          deadline: null,
          status: 'active',
          createdOn: '2027-02-20',
        },
        {
          id: 'goal-3',
          type: 'study',
          subjectId: null,
          title: 'Done',
          currentValue: 10,
          targetValue: 10,
          deadline: '2027-03-20',
          status: 'completed',
          createdOn: '2027-02-20',
        },
      ],
      taskLabel: (subject, title) => `${subject}: ${title}`,
    })
    expect(snapshot.subjects[0]).toEqual({
      id: 'math',
      code: 'MATH',
      name: 'Mathematics',
      targetMark: 70,
      currentMark: 50,
      recentMarks: [55, 58],
      lastPracticeOn: '2027-03-01',
      minutesThisWeek: 20,
      minutesLastWeek: 90,
    })
    expect(snapshot.goals).toEqual([
      {
        id: 'goal-1',
        title: 'Ten sessions',
        createdOn: '2027-02-20',
        deadline: '2027-03-20',
        progressPercent: 20,
      },
    ])
  })
})
