import { describe, expect, it } from 'vitest'
import { AppError } from '../data/errors'
import { createDemoRepository } from './demoRepository'

// Monday 30 November 2026, 10:00 in South Africa.
const monday = () => new Date('2026-11-30T08:00:00Z')

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof AppError ? error.code : 'unexpected'
  }
}

describe('demo repository: goals', () => {
  it('gives Thabo a few goals and saves new ones in memory', async () => {
    const repository = createDemoRepository(monday)
    const goals = await repository.listGoals()
    expect(goals.map((goal) => goal.type)).toEqual(['subject', 'subject', 'study', 'academic'])
    expect(goals[1]).toMatchObject({ deadline: '2026-12-20', currentValue: 58, targetValue: 65 })

    const created = await repository.createGoal({
      type: 'study',
      subjectId: null,
      title: '  Ten hours of study  ',
      currentValue: 0,
      targetValue: 10,
      deadline: '2026-12-31',
    })
    expect(created).toMatchObject({ title: 'Ten hours of study', status: 'active' })
    expect(await repository.listGoals()).toHaveLength(5)
  })

  it('follows the server rules for marks, subjects and deadlines', async () => {
    const repository = createDemoRepository(monday)
    const base = {
      type: 'subject' as const,
      subjectId: 'demo-subject-math',
      title: 'Maths',
      currentValue: 50,
      targetValue: 70,
      deadline: null,
    }
    expect(await codeOf(repository.createGoal({ ...base, targetValue: 101 }))).toBe('invalid_input')
    expect(await codeOf(repository.createGoal({ ...base, subjectId: null }))).toBe('invalid_input')
    expect(await codeOf(repository.createGoal({ ...base, subjectId: 'demo-subject-hist' }))).toBe(
      'invalid_input',
    )
    expect(await codeOf(repository.createGoal({ ...base, deadline: '2026-11-29' }))).toBe(
      'invalid_input',
    )
    expect(await codeOf(repository.createGoal({ ...base, type: 'study', targetValue: 500 }))).toBe(
      null,
    )
  })

  it('updates progress, completes, and deletes', async () => {
    const repository = createDemoRepository(monday)
    expect(await repository.updateGoal('demo-goal-1', { currentValue: 60 })).toMatchObject({
      currentValue: 60,
      targetValue: 70,
    })
    expect(await repository.updateGoal('demo-goal-1', { status: 'completed' })).toMatchObject({
      status: 'completed',
    })
    await repository.deleteGoal('demo-goal-1')
    expect(await codeOf(repository.deleteGoal('demo-goal-1'))).toBe('not_found')
  })
})

describe('demo repository: planner', () => {
  it('lists a week of sessions around today, proposals included', async () => {
    const repository = createDemoRepository(monday)
    const today = await repository.listSessions('2026-11-30', '2026-11-30')
    expect(today.map((session) => session.startsAt)).toEqual([
      '2026-11-30T16:00:00+02:00',
      '2026-11-30T18:30:00+02:00',
    ])
    const week = await repository.listSessions('2026-11-26', '2026-12-06')
    expect(week.filter((session) => session.status === 'completed')).toHaveLength(4)
    expect(week.filter((session) => session.status === 'proposed')).toHaveLength(2)
    expect(await codeOf(repository.listSessions('2026-12-01', '2026-11-30'))).toBe('invalid_input')
  })

  it('completes a session through the shared streak, like a task', async () => {
    const repository = createDemoRepository(monday)
    const done = await repository.completeSession('demo-session-5', true)
    expect(done).toMatchObject({
      status: 'completed',
      milestone: 5,
      streak: { current: 5 },
      sessionsToday: 2,
      sessionsDoneToday: 1,
    })
    // A task ticked after the session does not celebrate the same run again.
    expect((await repository.completeTask('demo-task-1', true)).milestone).toBeNull()

    const undone = await repository.completeSession('demo-session-5', false)
    expect(undone).toMatchObject({ status: 'planned', completedAt: null, sessionsDoneToday: 0 })
    // The task still holds today's activity.
    expect(undone.streak.current).toBe(5)
  })

  it('refuses what the server refuses', async () => {
    const repository = createDemoRepository(monday)
    // A proposal must be accepted first, and tomorrow's session waits for tomorrow.
    expect(await codeOf(repository.completeSession('demo-session-11', true))).toBe('not_allowed')
    expect(await codeOf(repository.completeSession('demo-session-7', true))).toBe('not_allowed')
    // Completed yesterday, so it stays completed.
    expect(await codeOf(repository.completeSession('demo-session-4', false))).toBe('not_allowed')
    // A completed session can change its notes only.
    expect(await codeOf(repository.updateSession('demo-session-4', { durationMinutes: 30 }))).toBe(
      'not_allowed',
    )
    expect(await repository.updateSession('demo-session-4', { notes: 'Went well.' })).toMatchObject(
      { notes: 'Went well.', status: 'completed' },
    )
    expect(
      await codeOf(
        repository.createSession({
          subjectId: null,
          activity: 'Read',
          startsAt: '2026-12-01T16:00:00+02:00',
          durationMinutes: 4,
          notes: null,
        }),
      ),
    ).toBe('invalid_input')
  })

  it('accepts and rejects proposals', async () => {
    const repository = createDemoRepository(monday)
    expect(await repository.acceptProposal('demo-session-11')).toMatchObject({
      status: 'planned',
      source: 'template',
    })
    expect(await codeOf(repository.rejectProposal('demo-session-11'))).toBe('not_allowed')
    expect(await codeOf(repository.acceptProposal('demo-session-5'))).toBe('not_allowed')
    await repository.rejectProposal('demo-session-12')
    const left = await repository.listSessions('2026-11-30', '2026-12-06')
    expect(left.some((session) => session.status === 'proposed')).toBe(false)
  })

  it('saves a starter plan as template proposals that replace the old ones', async () => {
    const repository = createDemoRepository(monday)
    const created = await repository.createStarterPlan([
      {
        startsAt: '2026-12-01T14:00:00+02:00',
        durationMinutes: 45,
        activity: 'planner.activity.revise',
        subjectId: 'demo-subject-math',
      },
    ])
    expect(created).toEqual([
      expect.objectContaining({ status: 'proposed', source: 'template', notes: null }),
    ])
    const proposals = (await repository.listSessions('2026-11-30', '2026-12-06')).filter(
      (session) => session.status === 'proposed',
    )
    expect(proposals.map((session) => session.id)).toEqual([created[0]?.id])
    expect(
      await codeOf(
        repository.createStarterPlan([
          {
            startsAt: '2026-11-29T14:00:00+02:00',
            durationMinutes: 45,
            activity: 'planner.activity.revise',
            subjectId: null,
          },
        ]),
      ),
    ).toBe('invalid_input')
  })

  it('reads the onboarding study days and times', async () => {
    const repository = createDemoRepository(monday)
    expect(await repository.getStudyPreferences()).toEqual({
      studyDays: [1, 2, 3, 4, 5, 6],
      studyTimes: ['afternoon', 'evening'],
    })
  })
})
