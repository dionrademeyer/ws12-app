import { describe, expect, it } from 'vitest'
import { fakeClient } from '../test/fakeSupabaseClient'
import { AppError } from './errors'
import { createSupabaseRepository } from './supabaseRepository'

const user = { id: 'user-1', email: 'a@example.com', emailVerified: true }

const goalRow = {
  id: 'goal-1',
  type: 'subject',
  subject_id: 'subject-math',
  title: 'Improve Mathematics from 55% to 70%',
  current_value: '55.5',
  target_value: 70,
  deadline: '2027-06-30',
  status: 'active',
}

const sessionRow = {
  id: 'session-1',
  on_date: '2027-05-10',
  start_time: '14:00:00',
  starts_at: '2027-05-10T12:00:00+00:00',
  duration_minutes: 45,
  subject_id: 'subject-math',
  activity: 'planner.activity.revise',
  notes: null,
  status: 'proposed',
  source: 'template',
  completed_at: null,
}

const session = {
  id: 'session-1',
  subjectId: 'subject-math',
  activity: 'planner.activity.revise',
  startsAt: '2027-05-10T12:00:00+00:00',
  durationMinutes: 45,
  notes: null,
  status: 'proposed',
  source: 'template',
  completedAt: null,
}

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof AppError ? error.code : 'unexpected'
  }
}

describe('Supabase repository: goals', () => {
  it("lists the caller's goals with numbers read from numeric columns", async () => {
    const { client, calls } = fakeClient({
      tables: {
        goals: { data: [goalRow, { ...goalRow, id: 'goal-2', target_value: null }], error: null },
      },
    })
    const goals = await createSupabaseRepository(client, user).listGoals()
    expect(calls).toContainEqual({ table: 'goals', method: 'eq', args: ['learner_id', 'user-1'] })
    expect(goals[0]).toEqual({
      id: 'goal-1',
      type: 'subject',
      subjectId: 'subject-math',
      title: 'Improve Mathematics from 55% to 70%',
      currentValue: 55.5,
      targetValue: 70,
      deadline: '2027-06-30',
      status: 'active',
    })
    expect(goals[1]?.targetValue).toBeNull()
  })

  it('creates a goal as the caller with a trimmed title', async () => {
    const { client, calls } = fakeClient({
      tables: { goals: { data: goalRow, error: null } },
    })
    await createSupabaseRepository(client, user).createGoal({
      type: 'subject',
      subjectId: 'subject-math',
      title: '  Improve Mathematics  ',
      currentValue: 55,
      targetValue: 70,
      deadline: '2027-06-30',
    })
    expect(calls.find((call) => call.method === 'insert')?.args[0]).toEqual({
      learner_id: 'user-1',
      type: 'subject',
      subject_id: 'subject-math',
      title: 'Improve Mathematics',
      current_value: 55,
      target_value: 70,
      deadline: '2027-06-30',
    })
  })

  it('updates only the fields given, so a progress update leaves the deadline alone', async () => {
    const { client, calls } = fakeClient({
      tables: { goals: { data: goalRow, error: null } },
    })
    const repository = createSupabaseRepository(client, user)
    await repository.updateGoal('goal-1', { currentValue: 60 })
    expect(calls.find((call) => call.method === 'update')?.args[0]).toEqual({ current_value: 60 })
    expect(calls).toContainEqual({ table: 'goals', method: 'eq', args: ['id', 'goal-1'] })
  })

  it('deletes own goals and maps a failed check to invalid_input', async () => {
    const { client, calls } = fakeClient({
      tables: { goals: { data: null, error: { code: '23514', message: 'invalid_input' } } },
    })
    const repository = createSupabaseRepository(client, user)
    expect(await codeOf(repository.deleteGoal('goal-1'))).toBe('invalid_input')
    expect(calls.map((call) => call.method)).toEqual(['delete', 'eq', 'eq'])
    expect(
      await codeOf(
        repository.createGoal({
          type: 'exam',
          subjectId: null,
          title: 'Trials',
          currentValue: 0,
          targetValue: 120,
          deadline: null,
        }),
      ),
    ).toBe('invalid_input')
  })

  it('maps consent_required from the policy check', async () => {
    const { client } = fakeClient({
      tables: { goals: { data: null, error: { message: 'consent_required' } } },
    })
    expect(
      await codeOf(createSupabaseRepository(client, user).updateGoal('goal-1', { title: 'A' })),
    ).toBe('consent_required')
  })
})

describe('Supabase repository: planner', () => {
  it('reads the study days and times, or none when onboarding skipped them', async () => {
    const { client } = fakeClient({
      tables: {
        learner_preferences: {
          data: [{ study_days: [1, 3, 9], study_times: ['evening', 'night'] }],
          error: null,
        },
      },
    })
    expect(await createSupabaseRepository(client, user).getStudyPreferences()).toEqual({
      studyDays: [1, 3],
      studyTimes: ['evening'],
    })
    const empty = fakeClient({ tables: { learner_preferences: { data: [], error: null } } })
    expect(await createSupabaseRepository(empty.client, user).getStudyPreferences()).toEqual({
      studyDays: [],
      studyTimes: [],
    })
  })

  it('lists sessions through my_study_sessions for a range of days', async () => {
    const { client, raw } = fakeClient({ rpc: () => ({ data: [sessionRow], error: null }) })
    const sessions = await createSupabaseRepository(client, user).listSessions(
      '2027-05-10',
      '2027-05-16',
    )
    expect(raw.rpc).toHaveBeenCalledWith('my_study_sessions', {
      p_from: '2027-05-10',
      p_to: '2027-05-16',
    })
    expect(sessions).toEqual([session])
  })

  it('inserts a learner session with only the fields a client may write', async () => {
    const { client, calls } = fakeClient({
      tables: {
        study_sessions: {
          data: { ...sessionRow, status: 'planned', source: 'learner' },
          error: null,
        },
      },
    })
    await createSupabaseRepository(client, user).createSession({
      subjectId: null,
      activity: ' Exercise 4.2 ',
      startsAt: '2027-05-10T14:00:00+02:00',
      durationMinutes: 45,
      notes: '  ',
    })
    expect(calls.find((call) => call.method === 'insert')?.args[0]).toEqual({
      learner_id: 'user-1',
      subject_id: null,
      activity: 'Exercise 4.2',
      starts_at: '2027-05-10T14:00:00+02:00',
      duration_minutes: 45,
      notes: null,
    })
  })

  it('sends only the notes when a completed session is edited', async () => {
    const { client, calls } = fakeClient({
      tables: { study_sessions: { data: sessionRow, error: null } },
    })
    await createSupabaseRepository(client, user).updateSession('session-1', {
      notes: 'Went well',
    })
    expect(calls.find((call) => call.method === 'update')?.args[0]).toEqual({ notes: 'Went well' })
  })

  it('deletes own sessions', async () => {
    const { client, calls } = fakeClient({})
    await createSupabaseRepository(client, user).deleteSession('session-1')
    expect(calls).toEqual([
      { table: 'study_sessions', method: 'delete', args: [] },
      { table: 'study_sessions', method: 'eq', args: ['id', 'session-1'] },
      { table: 'study_sessions', method: 'eq', args: ['learner_id', 'user-1'] },
    ])
  })

  it('completes through complete_study_session and maps the streak', async () => {
    const { client, raw } = fakeClient({
      rpc: () => ({
        data: [
          {
            session_id: 'session-1',
            status: 'completed',
            completed_at: '2027-05-10T13:00:00Z',
            current_streak: 5,
            longest_streak: 9,
            last_active_on: '2027-05-10',
            milestone: 5,
            sessions_today: 3,
            sessions_done_today: 1,
          },
        ],
        error: null,
      }),
    })
    const result = await createSupabaseRepository(client, user).completeSession('session-1', true)
    expect(raw.rpc).toHaveBeenCalledWith('complete_study_session', {
      p_session_id: 'session-1',
      p_completed: true,
    })
    expect(result).toEqual({
      sessionId: 'session-1',
      status: 'completed',
      completedAt: '2027-05-10T13:00:00Z',
      streak: { current: 5, longest: 9, lastActiveOn: '2027-05-10' },
      milestone: 5,
      sessionsToday: 3,
      sessionsDoneToday: 1,
    })
  })

  it.each(['not_allowed', 'not_found', 'consent_required', 'invalid_input'])(
    'passes on %s from the session functions',
    async (code) => {
      const { client } = fakeClient({ rpc: () => ({ data: null, error: { message: code } }) })
      const repository = createSupabaseRepository(client, user)
      expect(await codeOf(repository.completeSession('session-1', false))).toBe(code)
      expect(await codeOf(repository.acceptProposal('session-1'))).toBe(code)
      expect(await codeOf(repository.rejectProposal('session-1'))).toBe(code)
    },
  )

  it('accepts and rejects proposals one at a time', async () => {
    const { client, raw } = fakeClient({
      rpc: (fn) => ({
        data: fn === 'accept_session_proposal' ? { ...sessionRow, status: 'planned' } : null,
        error: null,
      }),
    })
    const repository = createSupabaseRepository(client, user)
    expect(await repository.acceptProposal('session-1')).toEqual({ ...session, status: 'planned' })
    await repository.rejectProposal('session-2')
    expect(raw.rpc).toHaveBeenCalledWith('accept_session_proposal', { p_session_id: 'session-1' })
    expect(raw.rpc).toHaveBeenCalledWith('reject_session_proposal', { p_session_id: 'session-2' })
  })

  it('sends the starter plan slots in the shape create_starter_plan expects', async () => {
    const { client, raw } = fakeClient({ rpc: () => ({ data: [sessionRow], error: null }) })
    const created = await createSupabaseRepository(client, user).createStarterPlan([
      {
        startsAt: '2027-05-10T14:00:00+02:00',
        durationMinutes: 45,
        activity: 'planner.activity.revise',
        subjectId: 'subject-math',
      },
    ])
    expect(raw.rpc).toHaveBeenCalledWith('create_starter_plan', {
      p_slots: [
        {
          starts_at: '2027-05-10T14:00:00+02:00',
          duration_minutes: 45,
          activity: 'planner.activity.revise',
          subject_id: 'subject-math',
        },
      ],
    })
    expect(created).toEqual([session])
  })
})
