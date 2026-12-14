import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '../../data/errors'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'
import { undoDelayMs } from './PlannerScreen'

// Monday 7 December 2026, 10:00 in South Africa. The demo learner's sessions are worked out
// from this day: two today (16:00 Mathematics, 18:30 Physical Sciences), one completed on each
// of the four days before, more later this week and two starter plan proposals.
const now = new Date('2026-12-07T08:00:00Z')

function setup(overrides: Parameters<typeof mockRepository>[0] = {}, path = '/app/planner') {
  const repository = mockRepository(overrides)
  return { user: userEvent.setup(), ...renderWithBackend(path, { repository }), repository }
}

const todayTab = () => screen.getByRole('tab', { name: 'Today' })
const panel = () => screen.getByRole('tabpanel')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('Planner screen', () => {
  it("shows today's sessions as a time list with the next session to start", async () => {
    const { repository } = setup()
    const maths = await screen.findByRole('checkbox', { name: /Past paper, questions 4 to 6/ })
    expect(maths).toHaveAccessibleName(/16:00 to 17:00/)
    expect(maths).toHaveAccessibleName(/60 min/)
    expect(maths).toHaveAccessibleName(/Mathematics/)
    expect(maths).toHaveAccessibleName(/Check my answers with the memo/)
    expect(within(panel()).getByText('0 of 2 sessions done today')).toBeInTheDocument()
    expect(todayTab()).toHaveAttribute('aria-selected', 'true')
    const next = screen.getByRole('region', { name: 'Your next session' })
    expect(within(next).getByText('Mathematics: Past paper, questions 4 to 6')).toBeVisible()
    expect(within(next).getByText('Today at 16:00, 60 min')).toBeVisible()
    expect(repository.listSessions).toHaveBeenCalledWith('2026-11-30', '2027-01-03')
    expect(repository.listSessions).toHaveBeenCalledWith('2026-12-07', '2027-01-03')
  })

  it('"Start the next session" focuses that session so it can be ticked off', async () => {
    const { user, repository } = setup()
    await user.click(await screen.findByRole('button', { name: 'Start the next session' }))
    expect(repository.trackEvent).toHaveBeenCalledWith({
      name: 'study_session_started',
      props: { subject_id: 'demo-subject-math' },
    })
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: /questions 4 to 6/ })).toHaveFocus(),
    )
    expect(
      screen.getByText('Go for it. Tick the session off when you are done.'),
    ).toBeInTheDocument()
  })

  it('completes through completeSession with streak feedback, and unticks', async () => {
    const { user, repository } = setup()
    const maths = await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    await user.click(maths)
    expect(repository.completeSession).toHaveBeenCalledWith('demo-session-5', true)
    expect(
      await screen.findByText(
        'Nice. 1 of 2 sessions done today. 5 days in a row! That is a milestone. Well done.',
      ),
    ).toBeInTheDocument()
    expect(maths).toBeChecked()
    expect(within(panel()).getByText('1 of 2 sessions done today')).toBeInTheDocument()

    await user.click(maths)
    expect(repository.completeSession).toHaveBeenCalledWith('demo-session-5', false)
    expect(await screen.findByText('0 of 2 sessions done today.')).toBeInTheDocument()
    expect(maths).not.toBeChecked()
  })

  it('explains politely when an untick on a later day is refused', async () => {
    const { user } = setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    await user.click(screen.getByRole('tab', { name: 'Week' }))
    // Today is a Monday, so yesterday is in the week before.
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    const yesterday = within(panel()).getByRole('checkbox', {
      name: /Past paper, questions 1 to 3/,
    })
    expect(yesterday).toBeChecked()
    await user.click(yesterday)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You can only untick a session on the day you ticked it.',
    )
    expect(yesterday).toBeChecked()
  })

  it('cannot tick off a session before its day', async () => {
    const { user } = setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    await user.click(screen.getByRole('tab', { name: 'Week' }))
    const tomorrow = within(panel()).getByRole('checkbox', { name: /Plan my essay/ })
    expect(tomorrow).toBeDisabled()
    expect(tomorrow).toHaveAccessibleDescription('You can tick this off on the day.')
    expect(within(panel()).getAllByText('You can tick this off on the day.')[0]).toBeVisible()
    // The badge is left out of the name; the tick box state says done or not.
    expect(tomorrow).not.toHaveAccessibleName(/To do/)
    expect(tomorrow).toHaveAccessibleName(/Plan my essay$/)
  })

  it('shows suggested sessions on their own, translated, and accepts or rejects them', async () => {
    const { user, repository } = setup()
    const suggested = await screen.findByRole('region', { name: 'Suggested sessions' })
    expect(within(suggested).getByText('Physical Sciences: Revise')).toBeInTheDocument()
    expect(within(suggested).getByText('English Home Language: Summarise your notes')).toBeVisible()
    // Proposals are not part of the plan until accepted.
    await user.click(screen.getByRole('tab', { name: 'Week' }))
    expect(within(panel()).queryByRole('checkbox', { name: /Revise/ })).toBeNull()
    expect(within(panel()).getByRole('checkbox', { name: /Practice questions/ })).toBeVisible()

    await user.click(
      within(suggested).getByRole('button', { name: 'Accept Physical Sciences: Revise' }),
    )
    expect(repository.acceptProposal).toHaveBeenCalledWith('demo-session-11')
    expect(await screen.findByText('Added to your plan.')).toBeInTheDocument()
    expect(within(panel()).getByRole('checkbox', { name: /Revise/ })).toBeVisible()

    await user.click(
      screen.getByRole('button', { name: 'Reject English Home Language: Summarise your notes' }),
    )
    expect(repository.rejectProposal).toHaveBeenCalledWith('demo-session-12')
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Suggested sessions' })).toBeNull(),
    )
  })

  it('"Accept all" accepts each proposal with its own call', async () => {
    const { user, repository } = setup()
    await screen.findByRole('region', { name: 'Suggested sessions' })
    await user.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(await screen.findByText('2 sessions added to your plan.')).toBeInTheDocument()
    expect(repository.acceptProposal).toHaveBeenCalledTimes(2)
    expect(repository.acceptProposal).toHaveBeenNthCalledWith(1, 'demo-session-11')
    expect(repository.acceptProposal).toHaveBeenNthCalledWith(2, 'demo-session-12')
  })

  it('builds a starter plan from the empty state and offers it for acceptance', async () => {
    const { user, repository } = setup({ listSessions: async () => [] })
    expect(await screen.findByText("Let's build your first study plan.")).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create study plan' }))
    expect(repository.getStudyPreferences).toHaveBeenCalled()
    const slots = repository.createStarterPlan.mock.calls[0]?.[0] ?? []
    // Monday to Saturday, afternoon and evening, two a day, from today on.
    expect(slots).toHaveLength(12)
    expect(slots[0]).toEqual({
      startsAt: '2026-12-07T14:00:00+02:00',
      durationMinutes: 45,
      activity: 'planner.activity.revise',
      subjectId: 'demo-subject-math',
    })
    expect(new Set(slots.map((slot) => slot.subjectId)).size).toBe(4)
    const suggested = await screen.findByRole('region', { name: 'Suggested sessions' })
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Suggested sessions' })).toHaveFocus(),
    )
    expect(
      screen.getByText('Here is a suggested week. Accept the sessions you want to keep.'),
    ).toBeInTheDocument()
    expect(within(suggested).getAllByRole('button', { name: /^Reject / })).toHaveLength(12)
  })

  it('explains an empty starter plan', async () => {
    const { user, repository } = setup({
      listSessions: async () => [],
      getStudyPreferences: async () => ({ studyDays: [], studyTimes: ['evening'] }),
    })
    await user.click(await screen.findByRole('button', { name: 'Create study plan' }))
    expect(
      await screen.findByText('Choose the days you can study, then we can build your plan.'),
    ).toBeInTheDocument()
    expect(repository.createStarterPlan).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Add a session myself' }))
    expect(screen.getByRole('form', { name: 'New study session' })).toBeInTheDocument()
  })

  it('adds a session after checking the form, warning about an overlap', async () => {
    const { user, repository } = setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    await user.click(within(panel()).getByRole('button', { name: 'Add a session' }))
    const form = screen.getByRole('form', { name: 'New study session' })
    expect(within(form).getByLabelText('Day')).toHaveValue('2026-12-07')
    expect(within(form).getByLabelText('Start time')).toHaveValue('10:30')
    const duration = within(form).getByLabelText('How long, in minutes')
    await user.clear(duration)
    await user.type(duration, '700')
    await user.click(within(form).getByRole('button', { name: 'Save session' }))
    expect(within(form).getByText('Add what you will study.')).toBeInTheDocument()
    expect(within(form).getByLabelText(/What will you study/)).toHaveFocus()
    expect(within(form).getByText('A session is 5 to 600 minutes long.')).toBeInTheDocument()
    expect(repository.createSession).not.toHaveBeenCalled()

    await user.click(within(form).getByRole('button', { name: 'Past paper' }))
    await user.clear(duration)
    await user.type(duration, '60')
    const time = within(form).getByLabelText('Start time')
    await user.clear(time)
    await user.type(time, '16:30')
    expect(
      within(form).getByText(
        'This overlaps with Mathematics: Past paper, questions 4 to 6 (16:00 to 17:00). You can still save it.',
      ),
    ).toBeInTheDocument()
    await user.selectOptions(within(form).getByLabelText('Subject (optional)'), 'Mathematics')
    await user.click(within(form).getByRole('button', { name: 'Save session' }))
    expect(repository.createSession).toHaveBeenCalledWith({
      subjectId: 'demo-subject-math',
      activity: 'planner.activity.pastPaper',
      startsAt: '2026-12-07T16:30:00+02:00',
      durationMinutes: 60,
      notes: null,
    })
    expect(await screen.findByText('Session added.')).toBeInTheDocument()
    expect(within(panel()).getAllByRole('checkbox')).toHaveLength(3)
  })

  it('edits only the notes of a completed session', async () => {
    const { user, repository } = setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    await user.click(screen.getByRole('tab', { name: 'Week' }))
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    await user.click(
      within(panel()).getByRole('button', {
        name: 'Edit Mathematics: Past paper, questions 1 to 3',
      }),
    )
    const form = screen.getByRole('form', { name: 'Edit session' })
    expect(within(form).getByText(/only the notes can change/)).toBeInTheDocument()
    expect(within(form).getByLabelText('Start time')).toBeDisabled()
    await user.type(within(form).getByLabelText('Notes (optional)'), 'Went well')
    await user.click(within(form).getByRole('button', { name: 'Save session' }))
    expect(repository.updateSession).toHaveBeenCalledWith('demo-session-4', { notes: 'Went well' })
  })

  it('deletes with undo: focus moves to Undo, then back to the restored session', async () => {
    const { user, repository } = setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    await user.click(
      screen.getByRole('button', { name: 'Delete Mathematics: Past paper, questions 4 to 6' }),
    )
    expect(screen.queryByRole('checkbox', { name: /questions 4 to 6/ })).toBeNull()
    expect(screen.getByText('Session deleted.')).toBeInTheDocument()
    const undo = screen.getByRole('button', { name: 'Undo: bring the session back' })
    expect(undo).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('checkbox', { name: /questions 4 to 6/ })).toBeInTheDocument()
    expect(screen.getByText('The session is back.')).toBeInTheDocument()
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Delete Mathematics: Past paper, questions 4 to 6' }),
      ).toHaveFocus(),
    )
    expect(repository.deleteSession).not.toHaveBeenCalled()
  })

  it('keeps the toast live region in the page before any message', async () => {
    setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    const regions = screen.getAllByRole('status')
    expect(regions.some((region) => region.textContent === '')).toBe(true)
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete Mathematics: Past paper, questions 4 to 6' }),
    )
    expect(regions.some((region) => region.textContent?.includes('Session deleted.'))).toBe(true)
  })

  it('pauses the undo time while the toast has focus or the pointer, then sends the delete', async () => {
    const { repository } = setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now })
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete Mathematics: Past paper, questions 4 to 6' }),
    )
    const undo = screen.getByRole('button', { name: 'Undo: bring the session back' })
    expect(undo).toHaveFocus()
    // Focused on Undo: no time runs out, however long the learner takes.
    act(() => vi.advanceTimersByTime(undoDelayMs * 5))
    expect(repository.deleteSession).not.toHaveBeenCalled()

    act(() => undo.blur())
    act(() => vi.advanceTimersByTime(undoDelayMs - 1000))
    expect(repository.deleteSession).not.toHaveBeenCalled()
    // The pointer over the toast stops the time again.
    fireEvent.mouseEnter(undo.parentElement!)
    act(() => vi.advanceTimersByTime(undoDelayMs))
    expect(repository.deleteSession).not.toHaveBeenCalled()
    fireEvent.mouseLeave(undo.parentElement!)
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(repository.deleteSession).toHaveBeenCalledWith('demo-session-5')
    expect(screen.queryByText('Session deleted.')).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /questions 4 to 6/ })).toBeNull()
  })

  it('moves between Today, Week and Month tabs with the keyboard', async () => {
    const { user } = setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    todayTab().focus()
    await user.keyboard('{ArrowRight}')
    const week = screen.getByRole('tab', { name: 'Week' })
    expect(week).toHaveFocus()
    expect(week).toHaveAttribute('aria-selected', 'true')
    expect(
      within(panel()).getByRole('heading', { name: 'Week of Monday, 07 December' }),
    ).toBeVisible()
    expect(within(panel()).getAllByRole('heading', { level: 3 })).toHaveLength(7)
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'Month' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowRight}')
    expect(todayTab()).toHaveFocus()
  })

  it('shows a month calendar with a summary per day and lists the chosen day', async () => {
    const { user } = setup()
    await screen.findByRole('checkbox', { name: /questions 4 to 6/ })
    await user.click(screen.getByRole('tab', { name: 'Month' }))
    expect(within(panel()).getByRole('heading', { name: 'December 2026' })).toBeVisible()
    const today = within(panel()).getByRole('button', { name: /07 December, today/ })
    expect(today).toHaveAccessibleName('Monday, 07 December, today, sessions: 2, done: 0')
    expect(today).toHaveAttribute('aria-pressed', 'true')
    const tuesday = within(panel()).getByRole('button', { name: /Tuesday, 08 December/ })
    expect(tuesday).toHaveAccessibleName('Tuesday, 08 December, sessions: 1, done: 0, suggested: 1')
    await user.click(tuesday)
    expect(
      within(panel()).getByRole('heading', { name: 'Sessions on Tuesday, 08 December' }),
    ).toBeVisible()
    expect(within(panel()).getByRole('checkbox', { name: /Plan my essay/ })).toBeVisible()
    await user.keyboard('{ArrowRight}')
    expect(within(panel()).getByRole('button', { name: /Wednesday, 09 December/ })).toHaveFocus()
  })

  it('shows a loading state and a retry after an error', async () => {
    let fail = true
    const { user } = setup({
      listSessions: async () => {
        if (fail) throw new AppError('network')
        return []
      },
    })
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
    expect(await screen.findByText("We couldn't load your planner.")).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText("Let's build your first study plan.")).toBeInTheDocument()
  })
})
