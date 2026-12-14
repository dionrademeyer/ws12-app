// @vitest-environment node
// Sprint 5 database rules: progress from real state, learner marks, analytics events with minimum
// data, admin aggregates that hide small groups, and the parent weekly summary
// (docs/api-contract.md, "Intelligence functions (Sprint 5)").
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  asAnon,
  asUser,
  createAdultLearner,
  createMinorLearner,
  createParent,
  createTestDatabase,
  createUser,
  type Tx,
} from './harness.ts'
import { nextWinRules } from '../../src/domain/nextWin.ts'

let db: PGlite
const subjectIds: Record<string, string> = {}

// 2027-03-10 is a Wednesday, so this week runs from Monday 2027-03-08 to Sunday 2027-03-14.
const base = '2027-03-10'

beforeAll(async () => {
  db = await createTestDatabase({ seed: true })
  await db.exec(`
    create or replace function public.app_now()
    returns timestamptz
    language sql
    stable
    set search_path = ''
    as $$
      select coalesce(nullif(current_setting('ws12.test_now', true), '')::timestamptz, now());
    $$;
  `)
  const subjects = await db.query<{ code: string; id: string }>(
    'select code, id from public.subjects',
  )
  for (const row of subjects.rows) subjectIds[row.code] = row.id
})

afterAll(async () => {
  await db.close()
})

function day(offset: number, from = base): string {
  const date = new Date(`${from}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

function sast(date: string, time: string): string {
  return `${date}T${time}:00+02:00`
}

const noon = (offset: number) => sast(day(offset), '12:00')

let emailCounter = 0
function email(label: string): string {
  emailCounter += 1
  return `${label}.${emailCounter}@example.test`
}

async function asLearnerAt<T>(userId: string, now: string, work: (tx: Tx) => Promise<T>) {
  return asUser(db, userId, async (tx) => {
    await tx.query("select set_config('ws12.test_now', $1, true)", [now])
    return work(tx)
  })
}

async function oneAt<T>(userId: string, now: string, sql: string, params: unknown[] = []) {
  const result = await asLearnerAt(userId, now, (tx) => tx.query<T>(sql, params))
  expect(result.rows).toHaveLength(1)
  return result.rows[0]!
}

function expectCode(work: Promise<unknown>, code: string) {
  return expect(work).rejects.toThrow(new RegExp(`^${code}$`))
}

async function newLearner(label: string, subjects: string[] = ['MATH', 'PHSC']) {
  const id = await createAdultLearner(db, email(label))
  await asUser(db, id, async (tx) => {
    for (const code of subjects) {
      await tx.query(
        'insert into public.learner_subjects (learner_id, subject_id, target_mark) values ($1, $2, 70)',
        [id, subjectIds[code]],
      )
    }
  })
  return id
}

async function addTask(
  learnerId: string,
  dueOn: string,
  subject: string | null,
  times: [string, string] | null = null,
): Promise<string> {
  const result = await asLearnerAt(learnerId, noon(0), (tx) =>
    tx.query<{ id: string }>(
      `insert into public.study_tasks (learner_id, subject_id, title, due_on, start_time, end_time)
       values ($1, $2, 'Practise', $3, $4, $5) returning id`,
      [learnerId, subject ? subjectIds[subject] : null, dueOn, times?.[0], times?.[1]],
    ),
  )
  return result.rows[0]!.id
}

async function tick(learnerId: string, taskId: string, now = noon(0)) {
  await asLearnerAt(learnerId, now, (tx) =>
    tx.query('select * from public.complete_study_task($1, true)', [taskId]),
  )
}

// Activity on an earlier day for a task in a subject, as the server would have written it.
async function pastSubjectActivity(
  learnerId: string,
  date: string,
  subject: string,
  minutes: number,
) {
  const task = await db.query<{ id: string }>(
    `insert into public.study_tasks (learner_id, subject_id, title, due_on, completed_at)
     values ($1, $2, 'Earlier work', $3, $4) returning id`,
    [learnerId, subjectIds[subject], date, sast(date, '17:00')],
  )
  await db.query(
    `insert into public.study_activity (learner_id, activity_on, kind, minutes, ref_id)
     values ($1, $2, 'task', $3, $4)`,
    [learnerId, date, minutes, task.rows[0]!.id],
  )
}

interface Progress {
  today: string
  week_start: string
  month_start: string
  has_activity: boolean
  week: {
    tasks_planned: number
    tasks_done: number
    sessions_planned: number
    sessions_done: number
    minutes: number
  }
  week_days: { on: string; minutes: number }[]
  month_days: { on: string; minutes: number }[]
  month: { minutes: number; study_days: number }
  streak: { current: number; longest: number }
  subjects: {
    subject_id: string
    target_mark: number | null
    current_mark: number | null
    recent_marks: number[]
    mark_count: number
    last_practice_on: string | null
    minutes_this_week: number
    minutes_last_week: number
  }[]
  goals: { active: number; completed: number }
  lessons: { completed: number; total: number }
  assessments: { questionnaire_id: string; completed_on: string }[]
}

async function progressOf(learnerId: string, now = noon(0)): Promise<Progress> {
  const row = await oneAt<{ my_progress: Progress }>(learnerId, now, 'select public.my_progress()')
  return row.my_progress
}

// Events about a person, apart from the sign-up event every test person already has.
async function eventsOf(userId: string, { withSignUp = false } = {}) {
  const result = await db.query<{ event: string; props: Record<string, unknown> }>(
    `select event, props from public.analytics_events
     where user_id = $1 and ($2 or event <> 'user_registered')
     order by id`,
    [userId, withSignUp],
  )
  return result.rows
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

describe('my_progress', () => {
  it('starts empty for a new learner, with this week and this month laid out day by day', async () => {
    const learner = await newLearner('progress.empty')
    const progress = await progressOf(learner)
    expect(progress.today).toBe(base)
    expect(progress.week_start).toBe('2027-03-08')
    expect(progress.month_start).toBe('2027-03-01')
    expect(progress.has_activity).toBe(false)
    expect(progress.week).toEqual({
      tasks_planned: 0,
      tasks_done: 0,
      sessions_planned: 0,
      sessions_done: 0,
      minutes: 0,
    })
    expect(progress.week_days.map((entry) => entry.on)).toEqual([
      '2027-03-08',
      '2027-03-09',
      '2027-03-10',
      '2027-03-11',
      '2027-03-12',
      '2027-03-13',
      '2027-03-14',
    ])
    expect(progress.month_days).toHaveLength(31)
    expect(progress.streak).toEqual({ current: 0, longest: 0 })
    expect(progress.subjects).toHaveLength(2)
    expect(progress.subjects[0]).toMatchObject({
      target_mark: 70,
      current_mark: null,
      recent_marks: [],
      mark_count: 0,
      last_practice_on: null,
      minutes_this_week: 0,
      minutes_last_week: 0,
    })
    expect(progress.goals).toEqual({ active: 0, completed: 0 })
    expect(progress.lessons).toEqual({ completed: 0, total: 52 })
    expect(progress.assessments).toEqual([])
  })

  it('counts this week from real tasks, sessions and activity in South African days', async () => {
    const learner = await newLearner('progress.week')
    const done = await addTask(learner, base, 'MATH', ['09:00', '10:30'])
    await addTask(learner, base, 'PHSC')
    await addTask(learner, day(2), null)
    await addTask(learner, day(5), null)
    await tick(learner, done)
    await pastSubjectActivity(learner, day(-1), 'PHSC', 40)
    await pastSubjectActivity(learner, day(-7), 'MATH', 120)
    await pastSubjectActivity(learner, day(-4), 'MATH', 30)

    await asLearnerAt(learner, noon(0), (tx) =>
      tx.query(
        `insert into public.study_sessions (learner_id, subject_id, activity, starts_at, duration_minutes)
         values ($1, $2, 'Past paper', $3, 60), ($1, $2, 'Past paper', $4, 60)`,
        [learner, subjectIds.MATH, sast(base, '15:00'), sast(day(6), '15:00')],
      ),
    )

    const progress = await progressOf(learner, sast(base, '20:00'))
    expect(progress.has_activity).toBe(true)
    expect(progress.week).toEqual({
      tasks_planned: 4,
      tasks_done: 2,
      sessions_planned: 1,
      sessions_done: 0,
      minutes: 130,
    })
    expect(progress.week_days.map((entry) => entry.minutes)).toEqual([0, 40, 90, 0, 0, 0, 0])
    expect(progress.month).toEqual({ minutes: 280, study_days: 4 })
    expect(progress.streak).toEqual({ current: 1, longest: 1 })

    const math = progress.subjects.find((entry) => entry.subject_id === subjectIds.MATH)!
    expect(math.last_practice_on).toBe(base)
    // Monday to Wednesday of this week against Monday to Wednesday of last week.
    expect(math.minutes_this_week).toBe(90)
    expect(math.minutes_last_week).toBe(120)
    const physics = progress.subjects.find((entry) => entry.subject_id === subjectIds.PHSC)!
    expect(physics.last_practice_on).toBe(day(-1))
    expect(physics.minutes_this_week).toBe(40)
  })

  it('moves to the new week at South African midnight', async () => {
    const learner = await newLearner('progress.midnight')
    const sundayNight = await progressOf(learner, sast('2027-03-14', '23:59'))
    expect(sundayNight.week_start).toBe('2027-03-08')
    const mondayMorning = await progressOf(learner, sast('2027-03-15', '00:01'))
    expect(mondayMorning.week_start).toBe('2027-03-15')
  })

  it('lists the three newest marks and how many there are', async () => {
    const learner = await newLearner('progress.marks')
    await asLearnerAt(learner, noon(0), async (tx) => {
      for (const [mark, offset] of [
        [40, -30],
        [55, -20],
        [60, -10],
        [72, -1],
      ] as const) {
        await tx.query(
          `insert into public.subject_marks (learner_id, subject_id, mark, kind, recorded_on)
           values ($1, $2, $3, 'test', $4)`,
          [learner, subjectIds.MATH, mark, day(offset)],
        )
      }
    })
    const progress = await progressOf(learner)
    const math = progress.subjects.find((entry) => entry.subject_id === subjectIds.MATH)!
    expect(math.recent_marks.map(Number)).toEqual([72, 60, 55])
    expect(math.mark_count).toBe(4)
  })

  it('shows each learner only their own progress', async () => {
    const busy = await newLearner('progress.busy')
    const other = await newLearner('progress.other')
    await tick(busy, await addTask(busy, base, 'MATH', ['09:00', '10:00']))
    await asLearnerAt(busy, noon(0), (tx) =>
      tx.query(
        `insert into public.subject_marks (learner_id, subject_id, mark, kind, recorded_on)
         values ($1, $2, 80, 'test', $3)`,
        [busy, subjectIds.MATH, base],
      ),
    )
    const progress = await progressOf(other)
    expect(progress.has_activity).toBe(false)
    expect(progress.week.minutes).toBe(0)
    expect(progress.subjects.every((entry) => entry.mark_count === 0)).toBe(true)
  })

  it('is not open to signed-out visitors', async () => {
    await expect(asAnon(db, (tx) => tx.query('select public.my_progress()'))).rejects.toThrow(
      /permission denied/,
    )
  })
})

// ---------------------------------------------------------------------------
// Marks
// ---------------------------------------------------------------------------

describe('subject marks', () => {
  function addMark(
    learnerId: string,
    values: { subject?: string; mark?: number; kind?: string; on?: string },
  ) {
    return asLearnerAt(learnerId, noon(0), (tx) =>
      tx.query(
        `insert into public.subject_marks (learner_id, subject_id, mark, kind, recorded_on)
         values ($1, $2, $3, $4, $5)`,
        [
          learnerId,
          subjectIds[values.subject ?? 'MATH'],
          values.mark ?? 60,
          values.kind ?? 'test',
          values.on ?? base,
        ],
      ),
    )
  }

  it("accepts a mark for one of the learner's subjects on a day up to today", async () => {
    const learner = await newLearner('marks.ok')
    await addMark(learner, { mark: 0, on: day(-730) })
    await addMark(learner, { mark: 100, kind: 'trial' })
  })

  it('rejects marks for other subjects, later days, very old days or outside 0 to 100', async () => {
    const learner = await newLearner('marks.bad')
    await expectCode(addMark(learner, { subject: 'ENHL' }), 'invalid_input')
    await expectCode(addMark(learner, { on: day(1) }), 'invalid_input')
    await expectCode(addMark(learner, { on: day(-731) }), 'invalid_input')
    await expect(addMark(learner, { mark: 101 })).rejects.toThrow(/check constraint/)
    await expect(addMark(learner, { kind: 'guess' })).rejects.toThrow(/check constraint/)
  })

  it('lets an old mark be corrected without moving its day', async () => {
    const learner = await newLearner('marks.old')
    await addMark(learner, { mark: 40, on: day(-700) })
    await asLearnerAt(learner, noon(60), (tx) =>
      tx.query(
        `update public.subject_marks set mark = 45, kind = 'assignment' where learner_id = $1`,
        [learner],
      ),
    )
    await expectCode(
      asLearnerAt(learner, noon(60), (tx) =>
        tx.query(`update public.subject_marks set recorded_on = $2 where learner_id = $1`, [
          learner,
          day(-701),
        ]),
      ),
      'invalid_input',
    )
  })

  it('does not let a learner add a mark for someone else or before consent', async () => {
    const learner = await newLearner('marks.owner')
    const other = await newLearner('marks.other')
    await expect(
      asLearnerAt(learner, noon(0), (tx) =>
        tx.query(
          `insert into public.subject_marks (learner_id, subject_id, mark, kind, recorded_on)
           values ($1, $2, 50, 'test', $3)`,
          [other, subjectIds.MATH, base],
        ),
      ),
    ).rejects.toThrow(/row-level security/)

    const minor = await createMinorLearner(db, email('marks.minor'))
    await db.query('insert into public.learner_subjects (learner_id, subject_id) values ($1, $2)', [
      minor,
      subjectIds.MATH,
    ])
    await expect(addMark(minor, {})).rejects.toThrow(/row-level security/)
  })
})

// ---------------------------------------------------------------------------
// Analytics events
// ---------------------------------------------------------------------------

describe('analytics events from the app', () => {
  function track(userId: string, event: string, props: unknown = {}) {
    return asUser(db, userId, (tx) =>
      tx.query('insert into public.analytics_events (user_id, event, props) values ($1, $2, $3)', [
        userId,
        event,
        JSON.stringify(props),
      ]),
    )
  }

  it('records the events the app may send, with their known properties', async () => {
    const learner = await newLearner('events.ok')
    await track(learner, 'next_win_shown', { rule_code: 'subject_practice' })
    await track(learner, 'tip_viewed', { tip_id: '6f1c2d3e-4b5a-4c6d-8e7f-001122334455' })
    await track(learner, 'onboarding_step_completed', { step: 3 })
    await track(learner, 'ai_question_asked', { had_source: false })
    const events = await eventsOf(learner)
    expect(events.map((entry) => entry.event)).toEqual([
      'next_win_shown',
      'tip_viewed',
      'onboarding_step_completed',
      'ai_question_asked',
    ])
  })

  it('rejects unknown events, unknown properties, wrong types and free text', async () => {
    const learner = await newLearner('events.bad')
    const bad: [string, unknown][] = [
      ['app_opened', {}],
      ['next_win_shown', { rule_code: 'subject_practice', name: 'thabo' }],
      ['next_win_shown', { rule_code: 'Thabo Mokoena' }],
      ['next_win_shown', { rule_code: 'thabo' }],
      ['next_win_shown', { rule_code: 'thabo@example.test' }],
      ['next_win_shown', { rule_code: 7 }],
      ['tip_viewed', { tip_id: 'not-a-uuid' }],
      ['onboarding_step_completed', { step: 2.5 }],
      ['onboarding_step_completed', { step: -1 }],
      ['onboarding_step_completed', { step: '3' }],
      ['ai_question_asked', { had_source: 'yes' }],
      ['ai_question_asked', ['had_source']],
    ]
    for (const [event, props] of bad) {
      await expectCode(track(learner, event, props), 'invalid_input')
    }
    expect(await eventsOf(learner)).toEqual([])
  })

  it('accepts every Your Next Win rule code the app can send', async () => {
    const learner = await newLearner('events.rules')
    for (const rule of nextWinRules) {
      await track(learner, 'next_win_acted', { rule_code: rule })
    }
    expect(await eventsOf(learner)).toHaveLength(nextWinRules.length)
  })

  it('leaves events about real actions to the database', async () => {
    const learner = await newLearner('events.server')
    for (const event of [
      'task_completed',
      'streak_extended',
      'purchase_completed',
      'consent_given',
    ]) {
      await expectCode(track(learner, event), 'not_allowed')
    }
  })

  it('records nothing for a minor before consent, and nothing about someone else', async () => {
    const minor = await createMinorLearner(db, email('events.minor'))
    await expect(track(minor, 'ai_tutor_opened')).rejects.toThrow(/row-level security/)
    const learner = await newLearner('events.self')
    await expect(
      asUser(db, learner, (tx) =>
        tx.query(
          `insert into public.analytics_events (user_id, event) values ($1, 'ai_tutor_opened')`,
          [minor],
        ),
      ),
    ).rejects.toThrow(/row-level security/)
  })

  it('cannot be read, changed or deleted by the app', async () => {
    const learner = await newLearner('events.read')
    await track(learner, 'ai_tutor_opened')
    for (const sql of [
      'select * from public.analytics_events',
      "update public.analytics_events set event = 'tip_viewed'",
      'delete from public.analytics_events',
    ]) {
      await expect(asUser(db, learner, (tx) => tx.query(sql))).rejects.toThrow(/permission denied/)
    }
    await expect(
      asUser(db, learner, (tx) =>
        tx.query(
          `insert into public.analytics_events (user_id, event, created_at)
           values ($1, 'ai_tutor_opened', now() - interval '1 year')`,
          [learner],
        ),
      ),
    ).rejects.toThrow(/permission denied/)
  })

  it('stops an app that sends too many events in a day', async () => {
    const learner = await newLearner('events.flood')
    await asUser(db, learner, (tx) =>
      tx.query(
        `insert into public.analytics_events (user_id, event)
         select $1, 'ai_tutor_opened' from generate_series(1, 500)`,
        [learner],
      ),
    )
    await expectCode(track(learner, 'ai_tutor_opened'), 'rate_limited')
  })
})

describe('analytics events from real actions', () => {
  it('records sign-up with the sign-in method and the age answer', async () => {
    const google = await createUser(db, email('events.google'))
    await db.query(
      `update auth.users set raw_app_meta_data = '{"provider": "google"}' where id = $1`,
      [google],
    )
    await asUser(db, google, (tx) => tx.query('select public.declare_age(false)'))
    expect(await eventsOf(google, { withSignUp: true })).toEqual([
      { event: 'user_registered', props: { method: 'google', is_adult: false } },
    ])
  })

  it('records tasks, ticks, sessions, goals and the streak without names or text', async () => {
    const learner = await newLearner('events.actions')
    const task = await addTask(learner, base, 'MATH', ['09:00', '09:45'])
    await tick(learner, task)
    // An untick and a new tick the same day do not count the streak twice.
    await asLearnerAt(learner, noon(0), (tx) =>
      tx.query('select * from public.complete_study_task($1, false)', [task]),
    )
    await tick(learner, task)

    const session = await asLearnerAt(learner, noon(0), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.study_sessions (learner_id, subject_id, activity, starts_at, duration_minutes)
         values ($1, $2, 'My own words', $3, 50) returning id`,
        [learner, subjectIds.PHSC, sast(base, '10:00')],
      ),
    )
    await asLearnerAt(learner, noon(0), (tx) =>
      tx.query('select * from public.complete_study_session($1, true)', [session.rows[0]!.id]),
    )
    const goal = await asLearnerAt(learner, noon(0), (tx) =>
      tx.query<{ id: string }>(
        `insert into public.goals (learner_id, type, title, current_value, target_value)
         values ($1, 'study', 'Ten sessions', 1, 10) returning id`,
        [learner],
      ),
    )
    await asLearnerAt(learner, noon(0), (tx) =>
      tx.query(`update public.goals set status = 'completed' where id = $1`, [goal.rows[0]!.id]),
    )

    const events = await eventsOf(learner)
    expect(events).toEqual([
      { event: 'task_created', props: { source: 'learner' } },
      { event: 'task_completed', props: { subject_id: subjectIds.MATH } },
      { event: 'streak_extended', props: { length: 1 } },
      { event: 'task_completed', props: { subject_id: subjectIds.MATH } },
      { event: 'study_session_completed', props: { subject_id: subjectIds.PHSC, minutes: 50 } },
      { event: 'goal_created', props: { type: 'study' } },
      { event: 'goal_completed', props: { type: 'study' } },
    ])
    const text = JSON.stringify(events)
    expect(text).not.toContain('My own words')
    expect(text).not.toContain('Ten sessions')
    expect(text).not.toContain('@example.test')
  })

  it('records consent, the parent link and a paid purchase', async () => {
    const minor = await createMinorLearner(db, email('events.consent'))
    const parent = await createParent(db, email('events.parent'))
    const consent = await db.query<{ id: string }>(
      `insert into public.parental_consents (learner_id, contact_hash, policy_version)
       values ($1, 'hash', 'draft-2026-11') returning id`,
      [minor],
    )
    // Before consent nothing else about the minor is recorded.
    await db.query(`select public.track_server_event($1, 'tip_viewed', '{}')`, [minor])
    await db.query(
      `insert into public.parent_links (learner_id, parent_id, status, initiated_by)
       values ($1, $2, 'active', $1)`,
      [minor, parent],
    )
    await db.query(
      `update public.parental_consents set status = 'given', parent_user_id = $2, given_at = now()
       where id = $1`,
      [consent.rows[0]!.id, parent],
    )
    expect((await eventsOf(minor, { withSignUp: true })).map((entry) => entry.event)).toEqual([
      'user_registered',
      'consent_requested',
      'parent_link_created',
      'consent_given',
    ])
    expect((await eventsOf(minor))[1]!.props).toEqual({ initiated_by: 'learner' })

    const product = await db.query<{ id: string }>(
      `insert into public.products (code, tier, price_cents) values ('sprint5-product', 'r199', 19900)
       returning id`,
    )
    await db.query(
      `insert into public.purchases
         (buyer_email, buyer_user_id, product_id, provider, provider_ref, amount_cents, status)
       values ('buyer@example.test', $1, $2, 'payfast', 'sprint5-ref', 19900, 'pending')`,
      [parent, product.rows[0]!.id],
    )
    await db.query(`update public.purchases set status = 'paid' where provider_ref = 'sprint5-ref'`)
    const parentEvents = await eventsOf(parent)
    expect(parentEvents.at(-1)).toEqual({
      event: 'purchase_completed',
      props: { tier: 'r199', provider: 'payfast' },
    })
  })

  it("never lets an analytics problem undo the learner's action", async () => {
    const learner = await newLearner('events.broken')
    await db.exec(
      'alter table public.analytics_events add constraint sprint5_block check (false) not valid',
    )
    try {
      const task = await addTask(learner, base, 'MATH')
      await tick(learner, task)
      const done = await db.query(
        'select 1 from public.study_tasks where id = $1 and completed_at is not null',
        [task],
      )
      expect(done.rows).toHaveLength(1)
    } finally {
      await db.exec('alter table public.analytics_events drop constraint sprint5_block')
    }
  })
})

describe('admin_event_counts', () => {
  it('is for admins only', async () => {
    const learner = await newLearner('counts.learner')
    await expectCode(
      asUser(db, learner, (tx) =>
        tx.query('select * from public.admin_event_counts($1, $2)', [base, base]),
      ),
      'not_allowed',
    )
  })

  it('counts events and people per event, and hides groups smaller than five', async () => {
    const admin = await createAdultLearner(db, email('counts.admin'))
    await db.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [admin])
    await db.exec('delete from public.analytics_events')
    // Events are stamped with the real time when they are written, so count today's.
    const today = await db.query<{ today: string }>(
      "select (now() at time zone 'Africa/Johannesburg')::date::text as today",
    )
    const realToday = today.rows[0]!.today
    const learners = await Promise.all([1, 2, 3, 4, 5].map((n) => newLearner(`counts.${n}`)))
    for (const learner of learners) {
      await db.query(
        `insert into public.analytics_events (user_id, event)
         values ($1, 'tip_viewed'), ($1, 'tip_viewed')`,
        [learner],
      )
    }
    await db.query(
      `insert into public.analytics_events (user_id, event) values ($1, 'lesson_opened')`,
      [learners[0]],
    )
    const result = await asUser(db, admin, (tx) =>
      tx.query<{ event: string; events: number | null; people: number | null; hidden: boolean }>(
        `select * from public.admin_event_counts($1, $2)
         where event in ('tip_viewed', 'lesson_opened')`,
        [realToday, realToday],
      ),
    )
    expect(result.rows).toEqual([
      { event: 'lesson_opened', events: null, people: null, hidden: true },
      { event: 'tip_viewed', events: 10, people: 5, hidden: false },
    ])
    await expectCode(
      asUser(db, admin, (tx) =>
        tx.query('select * from public.admin_event_counts($1, $2)', [base, day(400)]),
      ),
      'invalid_input',
    )
  })
})

// ---------------------------------------------------------------------------
// Parent weekly summary
// ---------------------------------------------------------------------------

describe('parent_weekly_summary', () => {
  async function linkedFamily(label: string, status = 'active') {
    const learner = await newLearner(`${label}.child`)
    await db.query(`update public.profiles set first_name = 'Thabo' where id = $1`, [learner])
    const parent = await createParent(db, email(`${label}.parent`))
    await db.query(
      `insert into public.parent_links (learner_id, parent_id, status, initiated_by)
       values ($1, $2, $3, $1)`,
      [learner, parent, status],
    )
    return { learner, parent }
  }

  function summaryFor(parent: string, learner: string, weekStart: string | null = null) {
    return oneAt<{ parent_weekly_summary: Record<string, unknown> }>(
      parent,
      noon(0),
      'select public.parent_weekly_summary($1, $2)',
      [learner, weekStart],
    ).then((row) => row.parent_weekly_summary)
  }

  it('gives a linked parent the week in summary fields only', async () => {
    const { learner, parent } = await linkedFamily('weekly.ok')
    await pastSubjectActivity(learner, day(-2), 'MATH', 45)
    await tick(learner, await addTask(learner, base, 'PHSC', ['14:00', '14:30']))

    // A suggested activity and one in the learner's own words, both completed today.
    const morning = sast(base, '08:00')
    await asLearnerAt(learner, morning, (tx) =>
      tx.query('select * from public.create_starter_plan($1)', [
        JSON.stringify([
          {
            starts_at: sast(base, '09:00'),
            duration_minutes: 45,
            activity: 'planner.activity.pastPaper',
            subject_id: subjectIds.MATH,
          },
        ]),
      ]),
    )
    await asLearnerAt(learner, noon(0), async (tx) => {
      const proposal = await tx.query<{ id: string }>(
        `select id from public.study_sessions where learner_id = $1 and status = 'proposed'`,
        [learner],
      )
      await tx.query('select public.accept_session_proposal($1)', [proposal.rows[0]!.id])
      await tx.query('select * from public.complete_study_session($1, true)', [
        proposal.rows[0]!.id,
      ])
      const own = await tx.query<{ id: string }>(
        `insert into public.study_sessions (learner_id, subject_id, activity, starts_at, duration_minutes)
         values ($1, $2, 'Call my friend about the test', $3, 20) returning id`,
        [learner, subjectIds.PHSC, sast(base, '07:00')],
      )
      await tx.query('select * from public.complete_study_session($1, true)', [own.rows[0]!.id])
    })
    await db.query(
      `insert into public.learner_exam_dates (learner_id, kind, starts_on) values ($1, 'trial', $2)`,
      [learner, day(20)],
    )

    const summary = await summaryFor(parent, learner)
    expect(Object.keys(summary).sort()).toEqual([
      'activities',
      'assessments_completed',
      'complete',
      'current_streak',
      'first_name',
      'learner_id',
      'lessons_completed',
      'minutes',
      'next_exam',
      'sessions_done',
      'shared_results',
      'study_days',
      'subjects',
      'tasks_done',
      'week_end',
      'week_start',
    ])
    expect(summary).toMatchObject({
      first_name: 'Thabo',
      week_start: '2027-03-08',
      week_end: '2027-03-14',
      complete: false,
      study_days: [true, false, true, false, false, false, false],
      minutes: 45 + 30 + 45 + 20,
      tasks_done: 2,
      sessions_done: 2,
      lessons_completed: 0,
      current_streak: 1,
      next_exam: { kind: 'trial', days: 20 },
      activities: [{ key: 'planner.activity.pastPaper', count: 1 }],
      assessments_completed: 0,
      shared_results: [],
    })
    expect(summary.subjects).toEqual([
      { subject_id: subjectIds.MATH, name_en: 'Mathematics', name_af: 'Wiskunde', minutes: 90 },
      {
        subject_id: subjectIds.PHSC,
        name_en: 'Physical Sciences',
        name_af: 'Fisiese Wetenskappe',
        minutes: 50,
      },
    ])
    const text = JSON.stringify(summary)
    expect(text).not.toContain('Call my friend')
    expect(text).not.toContain('Practise')
    expect(text).not.toMatch(/\d{2}:\d{2}/)
  })

  it('gives an earlier whole week, and refuses weeks that are not Mondays, later or too old', async () => {
    const { learner, parent } = await linkedFamily('weekly.range')
    await pastSubjectActivity(learner, day(-7), 'MATH', 30)
    const lastWeek = await summaryFor(parent, learner, '2027-03-01')
    expect(lastWeek).toMatchObject({ complete: true, minutes: 30, week_end: '2027-03-07' })
    await summaryFor(parent, learner, day(-2 - 7 * 12))
    for (const weekStart of [base, '2027-03-15', day(-2 - 7 * 13)]) {
      await expectCode(summaryFor(parent, learner, weekStart), 'invalid_input')
    }
  })

  it('refuses parents who are not actively linked, learners, and children without consent', async () => {
    const { learner, parent } = await linkedFamily('weekly.pending', 'pending')
    await expectCode(summaryFor(parent, learner), 'not_allowed')
    const stranger = await createParent(db, email('weekly.stranger'))
    await expectCode(summaryFor(stranger, learner), 'not_allowed')
    await expectCode(summaryFor(learner, learner), 'not_allowed')

    const minor = await createMinorLearner(db, email('weekly.minor'))
    const minorParent = await createParent(db, email('weekly.minor.parent'))
    await db.query(
      `insert into public.parent_links (learner_id, parent_id, status, initiated_by)
       values ($1, $2, 'active', $1)`,
      [minor, minorParent],
    )
    await expectCode(summaryFor(minorParent, minor), 'not_allowed')
  })
})
