import { describe, expect, it } from 'vitest'
import { fakeClient } from '../test/fakeSupabaseClient'
import { AppError } from './errors'
import { createSupabaseRepository } from './supabaseRepository'

const user = { id: 'user-1', email: 'a@example.com', emailVerified: true }

const progressJson = {
  today: '2027-03-10',
  week_start: '2027-03-08',
  month_start: '2027-03-01',
  has_activity: true,
  week: { tasks_planned: 4, tasks_done: 2, sessions_planned: 1, sessions_done: 0, minutes: 130 },
  week_days: [{ on: '2027-03-08', minutes: 0 }],
  month_days: [{ on: '2027-03-01', minutes: 30 }],
  month: { minutes: 280, study_days: 4 },
  streak: { current: 1, longest: 3 },
  subjects: [
    {
      subject_id: 'subject-math',
      target_mark: 70,
      current_mark: null,
      recent_marks: ['72.00', 60],
      mark_count: 2,
      last_practice_on: '2027-03-10',
      minutes_this_week: 90,
      minutes_last_week: 120,
    },
  ],
  goals: { active: 2, completed: 1 },
  lessons: { completed: 0, total: 52 },
  assessments: null,
}

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof AppError ? error.code : 'unexpected'
  }
}

describe('Supabase repository: progress', () => {
  it('reads my_progress into app shapes, with marks as numbers', async () => {
    const { client, raw } = fakeClient({ rpc: () => ({ data: progressJson, error: null }) })
    const progress = await createSupabaseRepository(client, user).getProgress()
    expect(raw.rpc).toHaveBeenCalledWith('my_progress', undefined)
    expect(progress).toEqual({
      today: '2027-03-10',
      weekStart: '2027-03-08',
      monthStart: '2027-03-01',
      hasActivity: true,
      week: { tasksPlanned: 4, tasksDone: 2, sessionsPlanned: 1, sessionsDone: 0, minutes: 130 },
      weekDays: [{ on: '2027-03-08', minutes: 0 }],
      monthDays: [{ on: '2027-03-01', minutes: 30 }],
      month: { minutes: 280, studyDays: 4 },
      streak: { current: 1, longest: 3 },
      subjects: [
        {
          subjectId: 'subject-math',
          targetMark: 70,
          currentMark: null,
          recentMarks: [72, 60],
          markCount: 2,
          lastPracticeOn: '2027-03-10',
          minutesThisWeek: 90,
          minutesLastWeek: 120,
        },
      ],
      goals: { active: 2, completed: 1 },
      lessons: { completed: 0, total: 52 },
      assessments: [],
    })
  })

  it('saves a mark for the signed-in learner and passes on the server code', async () => {
    const { client, calls } = fakeClient({})
    await createSupabaseRepository(client, user).addSubjectMark({
      subjectId: 'subject-math',
      mark: 64,
      kind: 'test',
      recordedOn: '2027-03-09',
    })
    expect(calls).toContainEqual({
      table: 'subject_marks',
      method: 'insert',
      args: [
        {
          learner_id: 'user-1',
          subject_id: 'subject-math',
          mark: 64,
          kind: 'test',
          recorded_on: '2027-03-09',
        },
      ],
    })

    const failing = fakeClient({
      tables: {
        subject_marks: { data: null, error: { message: 'invalid_input', code: 'P0001' } },
      },
    })
    expect(
      await codeOf(
        createSupabaseRepository(failing.client, user).addSubjectMark({
          subjectId: 'subject-enhl',
          mark: 50,
          kind: 'test',
          recordedOn: '2027-03-09',
        }),
      ),
    ).toBe('invalid_input')
  })
})

describe('Supabase repository: analytics', () => {
  it('records an event for the signed-in user with ids checked', async () => {
    const { client, calls } = fakeClient({})
    const repository = createSupabaseRepository(client, user)
    await repository.trackEvent({ name: 'next_win_shown', props: { rule_code: 'plan_today' } })
    await repository.trackEvent({ name: 'tip_viewed', props: { tip_id: 'demo-tip' } })
    const inserts = calls.filter((call) => call.method === 'insert')
    expect(inserts).toEqual([
      {
        table: 'analytics_events',
        method: 'insert',
        args: [{ user_id: 'user-1', event: 'next_win_shown', props: { rule_code: 'plan_today' } }],
      },
      {
        table: 'analytics_events',
        method: 'insert',
        args: [{ user_id: 'user-1', event: 'tip_viewed', props: {} }],
      },
    ])
  })
})

describe('Supabase repository: parent weekly summary', () => {
  it('asks for one child and week and reads the summary fields', async () => {
    const { client, raw } = fakeClient({
      rpc: () => ({
        data: {
          learner_id: 'child-1',
          first_name: 'Thabo',
          week_start: '2027-03-08',
          week_end: '2027-03-14',
          complete: false,
          study_days: [true, false, false, false, false, false, false],
          minutes: 45,
          tasks_done: 1,
          sessions_done: 0,
          lessons_completed: 0,
          current_streak: 1,
          next_exam: null,
          subjects: [{ subject_id: 's', name_en: 'Mathematics', name_af: 'Wiskunde', minutes: 45 }],
          activities: [{ key: 'planner.activity.revise', count: 1 }],
          assessments_completed: 0,
          shared_results: null,
        },
        error: null,
      }),
    })
    const summary = await createSupabaseRepository(client, user).getParentWeeklySummary(
      'child-1',
      '2027-03-08',
    )
    expect(raw.rpc).toHaveBeenCalledWith('parent_weekly_summary', {
      p_learner_id: 'child-1',
      p_week_start: '2027-03-08',
    })
    expect(summary).toMatchObject({
      firstName: 'Thabo',
      studyDays: [true, false, false, false, false, false, false],
      subjects: [{ subjectId: 's', name: { en: 'Mathematics', af: 'Wiskunde' }, minutes: 45 }],
      activities: [{ key: 'planner.activity.revise', count: 1 }],
      sharedResults: [],
    })
  })

  it('passes not_allowed on for a parent who is not linked', async () => {
    const { client } = fakeClient({
      rpc: () => ({ data: null, error: { message: 'not_allowed', code: 'P0001' } }),
    })
    expect(await codeOf(createSupabaseRepository(client, user).getParentWeeklySummary('x'))).toBe(
      'not_allowed',
    )
  })
})
