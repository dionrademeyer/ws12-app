import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '../../data/errors'
import type { ProgressSummary } from '../../data/progress'
import { createDemoRepository } from '../../demo/demoRepository'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'

// Wednesday 10 March 2027, 10:00 in South Africa. Only Date is faked, so timers still run.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-03-10T08:00:00Z'))
})
afterEach(() => vi.useRealTimers())

function setup(overrides: Parameters<typeof mockRepository>[0] = {}) {
  const repository = mockRepository(overrides)
  return {
    user: userEvent.setup(),
    ...renderWithBackend('/app/progress', { repository }),
  }
}

async function demoProgress(change: (data: ProgressSummary) => ProgressSummary) {
  return change(await createDemoRepository().getProgress())
}

describe('Progress screen', () => {
  it('shows the week, the subject that needs attention, the subjects and the charts', async () => {
    setup()
    expect(await screen.findByRole('heading', { name: 'Progress', level: 1 })).toBeInTheDocument()
    expect(await screen.findByText('0 of 4 tasks done this week')).toBeInTheDocument()
    expect(
      screen.getByRole('progressbar', { name: 'Overall study progress this week' }),
    ).toHaveAttribute('aria-valuenow', '0')

    expect(screen.getByText('Physical Sciences needs attention')).toBeInTheDocument()
    expect(
      screen.getByText('Physical Sciences is at 53%, 12 points below your target of 65%.'),
    ).toBeInTheDocument()
    const practise = screen.getAllByRole('link', { name: 'Practise Physical Sciences' })
    expect(practise[0]).toHaveAttribute('href', '/app/planner?subject=demo-subject-phsc')

    const maths = screen.getByRole('progressbar', { name: 'Mathematics mark' })
    expect(maths).toHaveAttribute('aria-valuetext', '63%, target 70%')
    expect(screen.getByText('Based on your last 3 marks')).toBeInTheDocument()
    expect(screen.getByText('Based on your last 2 marks')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Add a mark for English Home Language' }),
    ).toBeInTheDocument()

    expect(screen.getByText('Study time this week')).toBeInTheDocument()
    expect(screen.getByText('1 h 30 min')).toBeInTheDocument()
    expect(screen.getByText('4 days')).toBeInTheDocument()
    expect(screen.getByText('0 of 4 goals reached')).toBeInTheDocument()
    expect(screen.getByText('0 of 52 lessons')).toBeInTheDocument()
    expect(screen.getByText('No self-assessments completed yet.')).toBeInTheDocument()

    const week = await screen.findByRole('heading', { name: "This week's study" })
    const weekCard = week.closest('section')!
    expect(
      within(weekCard).getByText(
        /^1 h 30 min on 2 study days\. Best day: Monday,? 0?8 March, 45 min\.$/,
      ),
    ).toBeInTheDocument()
    expect(within(weekCard).getByText(/^Tuesday,? 0?9 March: 45 min$/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Study in March 2027' })).toBeInTheDocument()
  })

  it('invites a first study session before there is any activity', async () => {
    const empty = await demoProgress((data) => ({
      ...data,
      hasActivity: false,
      week: { tasksPlanned: 0, tasksDone: 0, sessionsPlanned: 0, sessionsDone: 0, minutes: 0 },
      subjects: data.subjects.map((subject) => ({ ...subject, recentMarks: [], markCount: 0 })),
    }))
    setup({ getProgress: async () => empty })
    expect(
      await screen.findByText('Your progress shows up after your first study session.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start studying' })).toHaveAttribute(
      'href',
      '/app/planner',
    )
    expect(screen.getByText('No study planned this week yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Plan my week' })).toHaveAttribute(
      'href',
      '/app/planner',
    )
    expect(screen.queryByText('Needs attention')).not.toBeInTheDocument()
    expect(screen.queryByText(/ needs attention$/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: "This week's study" })).not.toBeInTheDocument()
    expect(screen.getAllByText('No mark yet')).toHaveLength(4)
  })

  it('adds a mark, checks it first and shows the new standing', async () => {
    const { user, repository } = setup()
    await user.click(
      await screen.findByRole('button', { name: 'Add a mark for English Home Language' }),
    )
    const form = screen.getByRole('form', { name: 'Add a mark' })
    expect(within(form).getByRole('heading', { name: 'Add a mark' })).toHaveFocus()
    expect(within(form).getByLabelText('Subject')).toHaveValue('demo-subject-enhl')

    await user.type(within(form).getByLabelText('Mark (%)'), '120')
    await user.click(within(form).getByRole('button', { name: 'Save mark' }))
    expect(within(form).getByText('Enter a mark from 0 to 100.')).toBeInTheDocument()
    expect(within(form).getByLabelText('Mark (%)')).toHaveFocus()
    expect(repository.addSubjectMark).not.toHaveBeenCalled()

    await user.clear(within(form).getByLabelText('Mark (%)'))
    await user.type(within(form).getByLabelText('Mark (%)'), '71,5')
    await user.click(within(form).getByRole('radio', { name: 'Assignment' }))
    await user.click(within(form).getByRole('button', { name: 'Save mark' }))
    expect(repository.addSubjectMark).toHaveBeenCalledWith({
      subjectId: 'demo-subject-enhl',
      mark: 71.5,
      kind: 'assignment',
      recordedOn: '2027-03-10',
    })
    expect(await screen.findByText('Mark saved.')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'English Home Language mark' })).toHaveAttribute(
      'aria-valuetext',
      '72%, target 75%',
    )
    expect(screen.getByRole('heading', { name: 'Progress', level: 1 })).toHaveFocus()
  })

  it('says why a mark was not saved and keeps the form', async () => {
    const { user } = setup({
      addSubjectMark: async () => {
        throw new AppError('network')
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Add a mark' }))
    const form = screen.getByRole('form', { name: 'Add a mark' })
    await user.selectOptions(within(form).getByLabelText('Subject'), 'demo-subject-math')
    await user.type(within(form).getByLabelText('Mark (%)'), '64')
    await user.click(within(form).getByRole('button', { name: 'Save mark' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(/We couldn't save your mark\./)
    await user.click(within(form).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Add a mark' })).not.toBeInTheDocument()
  })

  it('says a saved mark is saved even when the fresh numbers fail to load', async () => {
    let calls = 0
    const demo = createDemoRepository()
    const { user } = setup({
      getProgress: async () => {
        calls += 1
        if (calls > 1) throw new AppError('network')
        return demo.getProgress()
      },
    })
    await user.click(
      await screen.findByRole('button', { name: 'Add a mark for English Home Language' }),
    )
    await user.type(screen.getByLabelText('Mark (%)'), '70')
    await user.click(screen.getByRole('button', { name: 'Save mark' }))
    expect(await screen.findByText('Mark saved.')).toBeInTheDocument()
    expect(await screen.findByText("We couldn't load your progress.")).toBeInTheDocument()
  })

  it('shows a retry when progress cannot load', async () => {
    let fail = true
    const { user } = setup({
      getProgress: async () => {
        if (fail) throw new AppError('network')
        return createDemoRepository().getProgress()
      },
    })
    expect(await screen.findByText("We couldn't load your progress.")).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('0 of 4 tasks done this week')).toBeInTheDocument()
  })

  it('reads in Afrikaans', async () => {
    window.localStorage.setItem('ws12.language', 'af')
    setup()
    expect(await screen.findByRole('heading', { name: 'Vordering', level: 1 })).toBeInTheDocument()
    expect(await screen.findByText('Fisiese Wetenskappe het aandag nodig')).toBeInTheDocument()
    expect(screen.getByText('0 van 4 take hierdie week voltooi')).toBeInTheDocument()
    expect(screen.getByText('1 uur 30 min')).toBeInTheDocument()
  })
})
