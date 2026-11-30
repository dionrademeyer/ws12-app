import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { TaskCompletion } from '../../data/dashboard'
import { AppError } from '../../data/errors'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'
import { summary, task } from './testData'

const tasks = [
  task(),
  task({
    id: 'task-2',
    title: 'Summarise notes',
    subjectId: 'demo-subject-phsc',
    startTime: null,
    endTime: null,
  }),
]

function completion(overrides: Partial<TaskCompletion> = {}): TaskCompletion {
  return {
    taskId: 'task-1',
    completedAt: '2026-11-30T08:00:00Z',
    streak: { current: 5, longest: 9, lastActiveOn: '2026-11-30' },
    milestone: null,
    tasksToday: 2,
    tasksDoneToday: 1,
    ...overrides,
  }
}

function plan() {
  return screen.getByRole('heading', { name: "Today's Study Plan" }).closest('section')!
}

function setup(overrides: Parameters<typeof mockRepository>[0] = {}) {
  const repository = mockRepository({
    getDashboardSummary: async () => summary(),
    listTasks: async () => structuredClone(tasks),
    completeTask: async (taskId, done) =>
      completion({ taskId, completedAt: done ? '2026-11-30T08:00:00Z' : null }),
    ...overrides,
  })
  return { user: userEvent.setup(), ...renderWithBackend('/app/dashboard', { repository }) }
}

describe("today's study plan", () => {
  it("lists the tasks due on the summary's day, with subject, time and progress", async () => {
    const { repository } = setup()
    const checkbox = await screen.findByRole('checkbox', { name: /Past paper/ })
    expect(repository.listTasks).toHaveBeenCalledWith('2026-11-30')
    expect(checkbox).toHaveAccessibleName(/Mathematics/)
    expect(checkbox).toHaveAccessibleName(/09:00 to 10:30/)
    expect(screen.getByRole('checkbox', { name: /Summarise notes/ })).toHaveAccessibleName(
      /Physical Sciences/,
    )
    expect(within(plan()).getByText('0 of 2 done today')).toBeInTheDocument()
  })

  it('ticks through completeTask and updates the progress straight away', async () => {
    let finish: (value: TaskCompletion) => void = () => undefined
    const { user, repository } = setup({
      completeTask: () => new Promise((resolve) => (finish = resolve)),
    })
    await user.click(await screen.findByRole('checkbox', { name: /Past paper/ }))
    expect(repository.completeTask).toHaveBeenCalledWith('task-1', true)
    expect(screen.getByRole('checkbox', { name: /Past paper/ })).toBeChecked()
    expect(within(plan()).getByText('1 of 2 done today')).toBeInTheDocument()
    finish(completion())
    expect(await screen.findByText('Nice. 1 of 2 done today.')).toBeInTheDocument()
  })

  it('unticks with done set to false', async () => {
    const { user, repository } = setup({
      listTasks: async () => [task({ completedAt: '2026-11-30T07:00:00Z' })],
    })
    const checkbox = await screen.findByRole('checkbox', { name: /Past paper/ })
    expect(checkbox).toBeChecked()
    await user.click(checkbox)
    expect(repository.completeTask).toHaveBeenCalledWith('task-1', false)
    await waitFor(() => expect(checkbox).not.toBeChecked())
  })

  it('puts the tick back and explains when the server refuses it', async () => {
    const { user } = setup({
      completeTask: async () => {
        throw new AppError('network')
      },
    })
    const checkbox = await screen.findByRole('checkbox', { name: /Past paper/ })
    await user.click(checkbox)
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.')
    expect(checkbox).not.toBeChecked()
    expect(within(plan()).getByText('0 of 2 done today')).toBeInTheDocument()
  })

  it('adds a task for today after checking the fields', async () => {
    const { user, repository } = setup()
    await user.click(await screen.findByRole('button', { name: 'Add a task' }))
    const form = screen.getByRole('form', { name: 'Add a task for today' })
    await user.click(within(form).getByRole('button', { name: 'Save task' }))
    expect(within(form).getByText('Give your task a name.')).toBeInTheDocument()
    expect(repository.addTask).not.toHaveBeenCalled()

    await user.type(within(form).getByLabelText(/What will you do/), 'Revise formulas')
    await user.selectOptions(within(form).getByLabelText('Subject (optional)'), 'Mathematics')
    await user.type(within(form).getByLabelText('Start time (optional)'), '18:00')
    await user.type(within(form).getByLabelText('End time (optional)'), '17:00')
    await user.click(within(form).getByRole('button', { name: 'Save task' }))
    expect(within(form).getByText('The end time must be after the start time.')).toBeVisible()

    await user.clear(within(form).getByLabelText('End time (optional)'))
    await user.type(within(form).getByLabelText('End time (optional)'), '19:00')
    await user.click(within(form).getByRole('button', { name: 'Save task' }))
    expect(repository.addTask).toHaveBeenCalledWith('2026-11-30', {
      title: 'Revise formulas',
      subjectId: 'demo-subject-math',
      startTime: '18:00',
      endTime: '19:00',
    })
    expect(await screen.findByRole('checkbox', { name: /Revise formulas/ })).toBeInTheDocument()
    expect(screen.getByText('Task added.')).toBeInTheDocument()
    expect(within(plan()).getByText('0 of 3 done today')).toBeInTheDocument()
  })

  it('keeps the form and shows the reason when saving fails', async () => {
    const { user } = setup({
      addTask: async () => {
        throw new AppError('consent_required')
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Add a task' }))
    const form = screen.getByRole('form', { name: 'Add a task for today' })
    await user.type(within(form).getByLabelText(/What will you do/), 'Revise')
    await user.click(within(form).getByRole('button', { name: 'Save task' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      "We couldn't save that. A parent or guardian needs to say yes first.",
    )
    expect(within(form).getByLabelText(/What will you do/)).toHaveValue('Revise')
  })

  it('edits a task', async () => {
    const { user, repository } = setup()
    await user.click(await screen.findByRole('button', { name: 'Edit Past paper' }))
    const form = screen.getByRole('form', { name: 'Edit task' })
    const title = within(form).getByLabelText(/What will you do/)
    await user.clear(title)
    await user.type(title, 'Past paper 2')
    await user.click(within(form).getByRole('button', { name: 'Save task' }))
    expect(repository.updateTask).toHaveBeenCalledWith('task-1', {
      title: 'Past paper 2',
      subjectId: 'demo-subject-math',
      startTime: '09:00',
      endTime: '10:30',
    })
  })

  it('deletes a task after a confirm', async () => {
    const { user, repository } = setup({ deleteTask: async () => undefined })
    await user.click(await screen.findByRole('button', { name: 'Delete Summarise notes' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this task?' })
    expect(dialog).toHaveTextContent('You can add it again later.')
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(repository.deleteTask).toHaveBeenCalledWith('task-2')
    await waitFor(() =>
      expect(screen.queryByRole('checkbox', { name: /Summarise notes/ })).not.toBeInTheDocument(),
    )
    expect(within(plan()).getByText('0 of 1 done today')).toBeInTheDocument()
  })

  it('shows up to four tasks and opens the rest in place', async () => {
    const six = Array.from({ length: 6 }, (_, index) =>
      task({ id: `task-${index + 1}`, title: `Task number ${index + 1}` }),
    )
    const { user } = setup({ listTasks: async () => structuredClone(six) })
    await screen.findByRole('checkbox', { name: /Task number 1/ })
    expect(within(plan()).getAllByRole('checkbox')).toHaveLength(4)
    expect(within(plan()).getByText('0 of 6 done today')).toBeInTheDocument()

    const more = within(plan()).getByRole('button', { name: 'Show all 6 tasks' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(more).toHaveAttribute('aria-controls', within(plan()).getByRole('list').id)
    await user.click(more)
    expect(within(plan()).getAllByRole('checkbox')).toHaveLength(6)
    expect(more).toHaveAccessibleName('Show fewer tasks')
    expect(more).toHaveAttribute('aria-expanded', 'true')
    expect(more).toHaveFocus()

    await user.click(more)
    expect(within(plan()).getAllByRole('checkbox')).toHaveLength(4)
    expect(screen.queryByRole('checkbox', { name: /Task number 5/ })).not.toBeInTheDocument()
  })

  it('has no show all button with four tasks and opens the list when a fifth is added', async () => {
    const four = Array.from({ length: 4 }, (_, index) =>
      task({ id: `task-${index + 1}`, title: `Task number ${index + 1}` }),
    )
    const { user } = setup({
      listTasks: async () => structuredClone(four),
      addTask: async (_day, input) => task({ id: 'task-5', ...input }),
    })
    await screen.findByRole('checkbox', { name: /Task number 4/ })
    expect(within(plan()).queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add a task' }))
    const form = screen.getByRole('form', { name: 'Add a task for today' })
    await user.type(within(form).getByLabelText(/What will you do/), 'Revise formulas')
    await user.click(within(form).getByRole('button', { name: 'Save task' }))
    expect(await screen.findByRole('checkbox', { name: /Revise formulas/ })).toBeInTheDocument()
    expect(within(plan()).getAllByRole('checkbox')).toHaveLength(5)
    expect(within(plan()).getByRole('button', { name: 'Show fewer tasks' })).toBeVisible()
  })

  it('offers to build the first plan when there are no tasks', async () => {
    const { user } = setup({ listTasks: async () => [] })
    expect(await screen.findByText("Let's build your first study plan.")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create study plan' }))
    expect(screen.getByRole('form', { name: 'Add a task for today' })).toBeInTheDocument()
  })

  it('shows a retry when the tasks fail to load', async () => {
    let fail = true
    const { user } = setup({
      listTasks: async () => {
        if (fail) throw new AppError('network')
        return structuredClone(tasks)
      },
    })
    expect(await screen.findByText("We couldn't load today's plan.")).toBeInTheDocument()
    fail = false
    await user.click(within(plan()).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('checkbox', { name: /Past paper/ })).toBeInTheDocument()
  })

  it('still loads the plan when the summary fails', async () => {
    const { repository } = setup({
      getDashboardSummary: async () => {
        throw new AppError('network')
      },
    })
    expect(await screen.findByRole('checkbox', { name: /Past paper/ })).toBeInTheDocument()
    expect(repository.listTasks).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/))
  })
})
