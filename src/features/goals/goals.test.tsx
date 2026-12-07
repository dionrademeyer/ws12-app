import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '../../data/errors'
import type { Goal } from '../../domain/goals'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'

// Monday 7 December 2026, 10:00 in South Africa.
const now = new Date('2026-12-07T08:00:00Z')

function goal(overrides: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    type: 'subject',
    subjectId: 'demo-subject-math',
    title: 'Improve Mathematics from 55% to 70%',
    currentValue: 55,
    targetValue: 70,
    deadline: '2027-01-21',
    status: 'active',
    ...overrides,
  }
}

const goals = [
  goal(),
  goal({
    id: 'goal-2',
    subjectId: 'demo-subject-phsc',
    title: 'Get 65% for Physical Sciences',
    currentValue: 58,
    targetValue: 65,
    deadline: '2026-12-27',
  }),
  goal({
    id: 'goal-3',
    type: 'study',
    subjectId: null,
    title: 'Complete 12 study sessions',
    currentValue: 4,
    targetValue: 12,
    deadline: null,
  }),
]

// Goals kept in memory for one test, so updates and deletes act on the goals listed.
function goalStore(initial: Goal[]) {
  let saved = structuredClone(initial)
  return {
    listGoals: async () => structuredClone(saved),
    updateGoal: async (goalId: string, changes: Partial<Goal>) => {
      const found = saved.find((entry) => entry.id === goalId)
      if (!found) throw new AppError('not_found')
      const updated = { ...found, ...changes }
      saved = saved.map((entry) => (entry.id === goalId ? updated : entry))
      return structuredClone(updated)
    },
    deleteGoal: async (goalId: string) => {
      saved = saved.filter((entry) => entry.id !== goalId)
    },
  }
}

function setup(overrides: Parameters<typeof mockRepository>[0] = {}, path = '/app/goals') {
  const repository = mockRepository({ ...goalStore(goals), ...overrides })
  return {
    user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }),
    ...renderWithBackend(path, { repository }),
  }
}

function cardFor(title: string) {
  return screen.getByRole('article', { name: title })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Goals screen', () => {
  it('groups goal cards by type with values, progress, deadline and an action', async () => {
    setup()
    const maths = await screen.findByRole('article', { name: /Improve Mathematics/ })
    expect(screen.getByRole('heading', { level: 2, name: 'Subject' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Study' })).toBeInTheDocument()
    expect(within(maths).getByText('55% now, target 70%')).toBeInTheDocument()
    expect(within(maths).getByText('79% of the way')).toBeInTheDocument()
    expect(within(maths).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '79')
    expect(within(maths).getByText('Deadline 21 January 2027, 45 days left')).toBeInTheDocument()
    expect(within(maths).getByText('Mathematics')).toBeInTheDocument()
    const study = cardFor('Complete 12 study sessions')
    expect(within(study).getByText('4 now, target 12')).toBeInTheDocument()
    expect(within(study).getByText('No deadline')).toBeInTheDocument()
    expect(within(study).queryByRole('button', { name: 'Continue practice' })).toBeNull()
  })

  it('highlights the action on the goal closest to its deadline', async () => {
    setup()
    const physics = await screen.findByRole('article', { name: /Physical Sciences/ })
    expect(within(physics).getByText('Closest deadline')).toBeInTheDocument()
    expect(within(physics).getByRole('button', { name: 'Continue practice' })).toHaveClass(
      'bg-gold',
    )
    const maths = cardFor('Improve Mathematics from 55% to 70%')
    expect(within(maths).queryByText('Closest deadline')).toBeNull()
  })

  it('opens the Planner add form with the subject from "Continue practice"', async () => {
    const { user } = setup()
    const maths = await screen.findByRole('article', { name: /Improve Mathematics/ })
    await user.click(within(maths).getByRole('button', { name: 'Continue practice' }))
    const form = await screen.findByRole('form', { name: 'New study session' })
    await waitFor(() =>
      expect(within(form).getByLabelText('Subject (optional)')).toHaveValue('demo-subject-math'),
    )
  })

  it('shows the empty state and creates the first goal', async () => {
    const { user, repository } = setup(goalStore([]))
    expect(await screen.findByText("You haven't created a goal yet.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New goal' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Create my first goal' }))
    const form = screen.getByRole('form', { name: 'New goal' })
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Subject' }), 'Mathematics')
    await user.type(within(form).getByLabelText(/Your goal/), 'Improve Mathematics')
    await user.type(within(form).getByLabelText('Your mark now (%)'), '55')
    await user.type(within(form).getByLabelText('Target mark (%)'), '70')
    await user.type(within(form).getByLabelText('Deadline (optional)'), '2027-06-30')
    await user.click(within(form).getByRole('button', { name: 'Save goal' }))
    expect(repository.createGoal).toHaveBeenCalledWith({
      type: 'subject',
      subjectId: 'demo-subject-math',
      title: 'Improve Mathematics',
      currentValue: 55,
      targetValue: 70,
      deadline: '2027-06-30',
    })
    expect(await screen.findByText('Goal created.')).toBeInTheDocument()
    expect(screen.getByRole('article', { name: 'Improve Mathematics' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New goal' })).toBeInTheDocument()
  })

  it('shows each validation error inline and blocks the save', async () => {
    const { user, repository } = setup()
    await user.click(await screen.findByRole('button', { name: 'New goal' }))
    const form = screen.getByRole('form', { name: 'New goal' })
    await user.type(within(form).getByLabelText('Your mark now (%)'), '120')
    await user.type(within(form).getByLabelText('Target mark (%)'), 'lots')
    await user.type(within(form).getByLabelText('Deadline (optional)'), '2026-12-01')
    await user.click(within(form).getByRole('button', { name: 'Save goal' }))
    expect(within(form).getByText('Give your goal a title.')).toBeInTheDocument()
    expect(within(form).getByText('Choose the subject for this goal.')).toBeInTheDocument()
    expect(within(form).getByText('Marks are between 0 and 100.')).toBeInTheDocument()
    expect(within(form).getByText('Enter a number of 0 or more.')).toBeInTheDocument()
    expect(within(form).getByText('Choose a deadline from today onwards.')).toBeInTheDocument()
    expect(within(form).getByLabelText(/Your goal/)).toHaveAttribute('aria-invalid', 'true')
    // Focus moves to the first field with an error.
    expect(within(form).getByRole('combobox', { name: 'Subject' })).toHaveFocus()
    expect(repository.createGoal).not.toHaveBeenCalled()
  })

  it('warns, without blocking, when the target is below the current value', async () => {
    const { user, repository } = setup()
    const study = await screen.findByRole('article', { name: 'Complete 12 study sessions' })
    await user.click(within(study).getByRole('button', { name: /^Edit/ }))
    const form = screen.getByRole('form', { name: 'Edit goal' })
    const target = within(form).getByLabelText(/^Target/)
    await user.clear(target)
    await user.type(target, '2')
    expect(
      within(form).getByText('Your target is lower than where you are now. Is that right?'),
    ).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Save goal' }))
    expect(repository.updateGoal).toHaveBeenCalledWith(
      'goal-3',
      expect.objectContaining({ targetValue: 2, currentValue: 4 }),
    )
  })

  it('lets a goal past its deadline be edited without moving the deadline', async () => {
    const { user, repository } = setup(goalStore([goal({ deadline: '2026-11-30' })]))
    const card = await screen.findByRole('article', { name: /Improve Mathematics/ })
    expect(within(card).getByText('Deadline was 30 November 2026')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: /^Edit/ }))
    const form = screen.getByRole('form', { name: 'Edit goal' })
    await user.click(within(form).getByRole('button', { name: 'Save goal' }))
    expect(repository.updateGoal).toHaveBeenCalled()
  })

  it('updates progress quickly and checks the value', async () => {
    const { user, repository } = setup()
    const maths = await screen.findByRole('article', { name: /Improve Mathematics/ })
    await user.click(within(maths).getByRole('button', { name: 'Update progress' }))
    const field = within(maths).getByLabelText('Your mark now (%)')
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, '101')
    await user.click(within(maths).getByRole('button', { name: 'Save progress' }))
    expect(within(maths).getByText('Marks are between 0 and 100.')).toBeInTheDocument()
    expect(field).toHaveFocus()
    await user.clear(field)
    await user.type(field, '62,5')
    await user.click(within(maths).getByRole('button', { name: 'Save progress' }))
    expect(repository.updateGoal).toHaveBeenCalledWith('goal-1', { currentValue: 62.5 })
    expect(await within(maths).findByText('62.5% now, target 70%')).toBeInTheDocument()
    expect(screen.getByText('Progress saved.')).toBeInTheDocument()
  })

  it('marks a goal complete and archives one, moving them to the finished list', async () => {
    const { user, repository } = setup()
    await screen.findByRole('article', { name: /Improve Mathematics/ })
    await user.click(
      screen.getByRole('button', { name: 'Mark Improve Mathematics from 55% to 70% complete' }),
    )
    expect(repository.updateGoal).toHaveBeenCalledWith('goal-1', { status: 'completed' })
    expect(await screen.findByText('Well done. Goal complete.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Archive Complete 12 study sessions' }))
    expect(repository.updateGoal).toHaveBeenCalledWith('goal-3', { status: 'archived' })
    const toggle = await screen.findByRole('button', {
      name: 'Show completed and archived goals (2)',
    })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    const reopen = screen.getByRole('button', {
      name: 'Make Improve Mathematics from 55% to 70% active again',
    })
    await user.click(reopen)
    expect(repository.updateGoal).toHaveBeenCalledWith('goal-1', { status: 'active' })
  })

  it('deletes only after the learner confirms', async () => {
    const { user, repository } = setup()
    await screen.findByRole('article', { name: /Improve Mathematics/ })
    await user.click(
      screen.getByRole('button', { name: 'Delete Improve Mathematics from 55% to 70%' }),
    )
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this goal?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(repository.deleteGoal).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole('button', { name: 'Delete Improve Mathematics from 55% to 70%' }),
    )
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    )
    expect(repository.deleteGoal).toHaveBeenCalledWith('goal-1')
    await waitFor(() =>
      expect(screen.queryByRole('article', { name: /Improve Mathematics/ })).toBeNull(),
    )
  })

  it('explains a refused save, such as consent still waiting', async () => {
    const { user } = setup({
      updateGoal: async () => {
        throw new AppError('consent_required')
      },
    })
    await screen.findByRole('article', { name: /Improve Mathematics/ })
    await user.click(
      screen.getByRole('button', { name: 'Mark Improve Mathematics from 55% to 70% complete' }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "We couldn't save that. A parent or guardian needs to say yes first.",
    )
  })

  it('shows a skeleton while loading and a retry after an error', async () => {
    let fail = true
    const { user, repository } = setup({
      listGoals: async () => {
        if (fail) throw new AppError('network')
        return structuredClone(goals)
      },
    })
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
    expect(await screen.findByText("We couldn't load your goals.")).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('article', { name: /Improve Mathematics/ })).toBeInTheDocument()
    expect(repository.listGoals).toHaveBeenCalledTimes(2)
  })
})
