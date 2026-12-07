// @vitest-environment node
// Sprint 4 database rules: goals, planner sessions, template and AI proposals, and the streak
// engine in South African time (docs/api-contract.md).
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  asAnon,
  asService,
  asUser,
  createAdultLearner,
  createMinorLearner,
  createTestDatabase,
  type Tx,
} from './harness.ts'

let db: PGlite
const subjectIds: Record<string, string> = {}

// A fixed week, so every test reads the same South African days. 2027-03-10 is a Wednesday.
const base = '2027-03-10'

beforeAll(async () => {
  db = await createTestDatabase({ seed: true })
  // The test clock: app_now() reads ws12.test_now when a test sets it.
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

// A moment in South African time (UTC+2 all year), for example sast(day(0), '23:30').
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

async function rowsAt<T>(
  userId: string,
  now: string,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await asLearnerAt(userId, now, (tx) => tx.query<T>(sql, params))
  return result.rows
}

async function oneAt<T>(userId: string, now: string, sql: string, params: unknown[] = []) {
  const rows = await rowsAt<T>(userId, now, sql, params)
  expect(rows).toHaveLength(1)
  return rows[0]!
}

function expectCode(work: Promise<unknown>, code: string) {
  return expect(work).rejects.toThrow(new RegExp(`^${code}$`))
}

async function newLearner(label: string, subjects: string[] = ['MATH', 'PHSC']) {
  const id = await createAdultLearner(db, email(label))
  await asUser(db, id, async (tx) => {
    for (const code of subjects) {
      await tx.query(
        'insert into public.learner_subjects (learner_id, subject_id) values ($1, $2)',
        [id, subjectIds[code]],
      )
    }
  })
  return id
}

// Activity on earlier days, written as the server would have written it.
async function pastActivity(learnerId: string, dates: string[]) {
  for (const date of dates) {
    await db.query(
      `insert into public.study_activity (learner_id, activity_on, kind, minutes)
       values ($1, $2, 'task', 30)`,
      [learnerId, date],
    )
  }
  await db.query('select public.refresh_streak($1, $2)', [learnerId, dates.at(-1)])
}

async function activityOf(learnerId: string) {
  const result = await db.query<{ activity_on: string; kind: string; minutes: number }>(
    `select activity_on::text, kind, minutes from public.study_activity
     where learner_id = $1 order by activity_on, kind`,
    [learnerId],
  )
  return result.rows
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

interface GoalInput {
  type?: string
  title?: string
  subject_id?: string | null
  current_value?: number | string
  target_value?: number | string | null
  deadline?: string | null
}

function insertGoal(learnerId: string, goal: GoalInput, now = noon(0)) {
  const values = {
    type: 'academic',
    title: 'Improve my average',
    subject_id: null,
    current_value: 55,
    target_value: 70,
    deadline: day(30),
    ...goal,
  }
  return oneAt<{ id: string }>(
    learnerId,
    now,
    `insert into public.goals
       (learner_id, type, title, subject_id, current_value, target_value, deadline)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [
      learnerId,
      values.type,
      values.title,
      values.subject_id,
      values.current_value,
      values.target_value,
      values.deadline,
    ],
  ).then((row) => row.id)
}

describe('goals: checked on the server (Product Bible 3.7)', () => {
  it('creates a goal of every type, trims the title and starts it active', async () => {
    const learner = await newLearner('goal.create')
    for (const type of ['academic', 'subject', 'study', 'exam', 'personal']) {
      await insertGoal(learner, {
        type,
        title: `  ${type} goal  `,
        subject_id: type === 'subject' ? subjectIds.MATH : null,
      })
    }
    const goals = await rowsAt(
      learner,
      noon(0),
      'select type, title, status, completed_at from public.goals order by created_at, type',
    )
    expect(goals).toHaveLength(5)
    for (const goal of goals) {
      expect(goal).toEqual(expect.objectContaining({ status: 'active', completed_at: null }))
    }
    expect(goals.map((goal) => (goal as { title: string }).title).sort()).toEqual([
      'academic goal',
      'exam goal',
      'personal goal',
      'study goal',
      'subject goal',
    ])
  })

  it('refuses an empty title and an unknown type', async () => {
    const learner = await newLearner('goal.title')
    for (const title of ['', '   ', 'x'.repeat(201)]) {
      await expectCode(insertGoal(learner, { title }), 'invalid_input')
    }
    await expectCode(insertGoal(learner, { type: 'career' }), 'invalid_input')
    expect(await insertGoal(learner, { title: 'x'.repeat(200) })).toEqual(expect.any(String))
  })

  it('keeps marks from 0 to 100 for academic, subject and exam goals', async () => {
    const learner = await newLearner('goal.marks')
    for (const type of ['academic', 'subject', 'exam']) {
      const subject_id = type === 'subject' ? subjectIds.MATH : null
      for (const values of [
        { current_value: 101 },
        { current_value: -1 },
        { target_value: 100.5 },
        { target_value: -0.5 },
        { current_value: 'NaN' },
      ]) {
        await expectCode(insertGoal(learner, { type, subject_id, ...values }), 'invalid_input')
      }
      await insertGoal(learner, { type, subject_id, current_value: 0, target_value: 100 })
      await insertGoal(learner, { type, subject_id, current_value: 55.5, target_value: null })
    }
  })

  it('lets study and personal goals count other things, never below 0', async () => {
    const learner = await newLearner('goal.units')
    for (const type of ['study', 'personal']) {
      await insertGoal(learner, { type, current_value: 12, target_value: 300 })
      await expectCode(insertGoal(learner, { type, current_value: -1 }), 'invalid_input')
      await expectCode(insertGoal(learner, { type, target_value: -5 }), 'invalid_input')
      await expectCode(insertGoal(learner, { type, target_value: 'Infinity' }), 'invalid_input')
    }
  })

  it("needs a subject for a subject goal, and only one of the learner's subjects", async () => {
    const learner = await newLearner('goal.subject', ['MATH'])
    await expectCode(insertGoal(learner, { type: 'subject', subject_id: null }), 'invalid_input')
    await expectCode(
      insertGoal(learner, { type: 'subject', subject_id: subjectIds.PHSC }),
      'invalid_input',
    )
    await expectCode(
      insertGoal(learner, { type: 'exam', subject_id: subjectIds.PHSC }),
      'invalid_input',
    )
    const id = await insertGoal(learner, { type: 'subject', subject_id: subjectIds.MATH })
    await expectCode(
      rowsAt(learner, noon(0), 'update public.goals set subject_id = $2 where id = $1', [
        id,
        subjectIds.PHSC,
      ]),
      'invalid_input',
    )
    await expectCode(
      rowsAt(learner, noon(0), 'update public.goals set subject_id = null where id = $1', [id]),
      'invalid_input',
    )
  })

  it('refuses a deadline in the past, by the South African date', async () => {
    const learner = await newLearner('goal.deadline')
    // 00:30 in South Africa is still the day before in UTC.
    const justAfterMidnight = sast(day(0), '00:30')
    await expectCode(insertGoal(learner, { deadline: day(-1) }, justAfterMidnight), 'invalid_input')
    const id = await insertGoal(learner, { deadline: day(0) }, justAfterMidnight)
    await insertGoal(learner, { deadline: null }, justAfterMidnight)

    await expectCode(
      rowsAt(learner, justAfterMidnight, 'update public.goals set deadline = $2 where id = $1', [
        id,
        day(-1),
      ]),
      'invalid_input',
    )

    // A week later the deadline has passed; the goal can still be edited and moved forward.
    const later = noon(7)
    await rowsAt(
      learner,
      later,
      "update public.goals set title = 'Still going', current_value = 60 where id = $1",
      [id],
    )
    await expectCode(
      rowsAt(learner, later, 'update public.goals set deadline = $2 where id = $1', [id, day(6)]),
      'invalid_input',
    )
    await rowsAt(learner, later, 'update public.goals set deadline = $2 where id = $1', [
      id,
      day(30),
    ])
    expect(
      await oneAt(learner, later, 'select title, deadline::text from public.goals where id = $1', [
        id,
      ]),
    ).toEqual({ title: 'Still going', deadline: day(30) })
  })

  it('updates progress and marks a goal complete, with completed_at set by the server', async () => {
    const learner = await newLearner('goal.progress')
    const id = await insertGoal(learner, {})
    await rowsAt(learner, noon(1), 'update public.goals set current_value = 72 where id = $1', [id])
    await rowsAt(learner, noon(2), "update public.goals set status = 'completed' where id = $1", [
      id,
    ])
    const done = await oneAt<{ status: string; completed_at: string }>(
      learner,
      noon(2),
      'select status, current_value::float as current_value, completed_at from public.goals where id = $1',
      [id],
    )
    expect(done).toEqual({
      status: 'completed',
      current_value: 72,
      completed_at: new Date(noon(2)),
    })

    await rowsAt(learner, noon(3), "update public.goals set title = 'Done it' where id = $1", [id])
    expect(
      (
        await oneAt<{ completed_at: Date }>(
          learner,
          noon(3),
          'select completed_at from public.goals where id = $1',
          [id],
        )
      ).completed_at,
    ).toEqual(new Date(noon(2)))

    await rowsAt(learner, noon(3), "update public.goals set status = 'archived' where id = $1", [
      id,
    ])
    expect(
      await oneAt(learner, noon(3), 'select status, completed_at from public.goals where id = $1', [
        id,
      ]),
    ).toEqual({ status: 'archived', completed_at: null })

    await expectCode(
      rowsAt(learner, noon(3), "update public.goals set status = 'paused' where id = $1", [id]),
      'invalid_input',
    )
    await expect(
      rowsAt(learner, noon(3), 'update public.goals set completed_at = now() where id = $1', [id]),
    ).rejects.toThrow(/permission denied/)
  })

  it('still accepts the first goal from onboarding, which has no target or deadline', async () => {
    const learner = await createAdultLearner(db, email('goal.onboarding'))
    await asLearnerAt(learner, noon(0), (tx) =>
      tx.query('select public.save_onboarding($1)', [
        {
          first_name: 'Lebo',
          grade: 12,
          school_id: null,
          school_name_other: null,
          province: 'GP',
          subjects: [{ code: 'MATH', target_mark: 70 }],
          exam_dates: [],
          study_days: ['mon'],
          study_bands: ['evening'],
          goal: '  Pass Maths with 70 percent ',
          career_interests: [],
        },
      ]),
    )
    expect(
      await rowsAt(learner, noon(0), 'select type, title, target_value from public.goals'),
    ).toEqual([{ type: 'academic', title: 'Pass Maths with 70 percent', target_value: null }])
  })

  it('needs consent, and keeps every learner to their own goals', async () => {
    const minor = await createMinorLearner(db, email('goal.minor'))
    await expect(insertGoal(minor, {})).rejects.toThrow(/row-level security/)

    const learnerA = await newLearner('goal.a')
    const learnerB = await newLearner('goal.b')
    const goalB = await insertGoal(learnerB, {})
    expect(await rowsAt(learnerA, noon(0), 'select id from public.goals')).toEqual([])
    const changed = await asLearnerAt(learnerA, noon(0), async (tx) => {
      const updated = await tx.query("update public.goals set title = 'Mine' where id = $1", [
        goalB,
      ])
      const deleted = await tx.query('delete from public.goals where id = $1', [goalB])
      return [updated.affectedRows, deleted.affectedRows]
    })
    expect(changed).toEqual([0, 0])
    await expect(insertGoalFor(learnerA, learnerB)).rejects.toThrow(/row-level security/)
    expect(await rowsAt(learnerB, noon(0), 'select title from public.goals')).toEqual([
      { title: 'Improve my average' },
    ])
  })
})

function insertGoalFor(callerId: string, ownerId: string) {
  return rowsAt(
    callerId,
    noon(0),
    `insert into public.goals (learner_id, type, title, current_value)
     values ($1, 'personal', 'Not mine', 0)`,
    [ownerId],
  )
}

// ---------------------------------------------------------------------------
// Planner sessions
// ---------------------------------------------------------------------------

interface SessionInput {
  activity?: string
  starts_at?: string
  duration_minutes?: number
  subject_id?: string | null
  notes?: string | null
}

function insertSession(learnerId: string, session: SessionInput = {}, now = noon(0)) {
  const values = {
    activity: 'Past paper 2019',
    starts_at: sast(day(0), '09:00'),
    duration_minutes: 45,
    subject_id: null,
    notes: null,
    ...session,
  }
  return oneAt<{ id: string }>(
    learnerId,
    now,
    `insert into public.study_sessions
       (learner_id, activity, starts_at, duration_minutes, subject_id, notes)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [
      learnerId,
      values.activity,
      values.starts_at,
      values.duration_minutes,
      values.subject_id,
      values.notes,
    ],
  ).then((row) => row.id)
}

interface CompleteResult {
  session_id: string
  status: string
  completed_at: Date | null
  current_streak: number
  longest_streak: number
  last_active_on: string | null
  milestone: number | null
  sessions_today: number
  sessions_done_today: number
}

function complete(learnerId: string, sessionId: string, now: string, completed = true) {
  return oneAt<CompleteResult>(
    learnerId,
    now,
    `select session_id, status, completed_at, current_streak, longest_streak,
       last_active_on::text, milestone, sessions_today, sessions_done_today
     from public.complete_study_session($1, $2)`,
    [sessionId, completed],
  )
}

async function summaryAt(learnerId: string, now: string) {
  return oneAt<{ today: string; current_streak: number; longest_streak: number }>(
    learnerId,
    now,
    'select today::text, current_streak, longest_streak from public.my_dashboard_summary()',
  )
}

describe('study sessions: learners add, edit and delete their own (Product Bible 3.8)', () => {
  it('saves a learner session as planned, from the learner, with the activity trimmed', async () => {
    const learner = await newLearner('session.create')
    const id = await insertSession(learner, {
      activity: '  Algebra revision ',
      subject_id: subjectIds.MATH,
      notes: '   ',
    })
    expect(
      await oneAt(
        learner,
        noon(0),
        'select activity, status, source, notes, completed_at from public.study_sessions where id = $1',
        [id],
      ),
    ).toEqual({
      activity: 'Algebra revision',
      status: 'planned',
      source: 'learner',
      notes: null,
      completed_at: null,
    })
  })

  it('refuses a duration outside 5 to 600 minutes, an empty activity and a subject not taken', async () => {
    const learner = await newLearner('session.rules', ['MATH'])
    for (const duration_minutes of [0, 4, 601, 720]) {
      await expectCode(insertSession(learner, { duration_minutes }), 'invalid_input')
    }
    for (const activity of ['', '   ', 'x'.repeat(201)]) {
      await expectCode(insertSession(learner, { activity }), 'invalid_input')
    }
    await expectCode(insertSession(learner, { subject_id: subjectIds.PHSC }), 'invalid_input')
    await expectCode(insertSession(learner, { notes: 'x'.repeat(2001) }), 'invalid_input')
    await insertSession(learner, { duration_minutes: 5 })
    await insertSession(learner, { duration_minutes: 600, subject_id: subjectIds.MATH })

    const id = await insertSession(learner)
    for (const [column, value] of [
      ['duration_minutes', 601],
      ['activity', ' '],
      ['subject_id', subjectIds.PHSC],
    ] as const) {
      await expectCode(
        rowsAt(learner, noon(0), `update public.study_sessions set ${column} = $2 where id = $1`, [
          id,
          value,
        ]),
        'invalid_input',
      )
    }
  })

  it('does not let a client set the source, status or completed_at', async () => {
    const learner = await newLearner('session.server.columns')
    for (const [column, value] of [
      ['source', 'ai'],
      ['source', 'template'],
      ['status', 'completed'],
      ['completed_at', noon(0)],
    ] as const) {
      await expect(
        rowsAt(
          learner,
          noon(0),
          `insert into public.study_sessions
             (learner_id, activity, starts_at, duration_minutes, ${column})
           values ($1, 'Revision', $2, 30, $3)`,
          [learner, noon(0), value],
        ),
        column,
      ).rejects.toThrow(/permission denied/)
    }
    const id = await insertSession(learner)
    for (const [column, value] of [
      ['source', 'ai'],
      ['status', 'completed'],
      ['completed_at', noon(0)],
    ] as const) {
      await expect(
        rowsAt(learner, noon(0), `update public.study_sessions set ${column} = $2 where id = $1`, [
          id,
          value,
        ]),
        column,
      ).rejects.toThrow(/permission denied/)
    }
  })

  it('needs consent, and keeps every learner to their own sessions', async () => {
    const minor = await createMinorLearner(db, email('session.minor'))
    await expect(insertSession(minor)).rejects.toThrow(/row-level security/)

    const learnerA = await newLearner('session.a')
    const learnerB = await newLearner('session.b')
    const sessionB = await insertSession(learnerB)
    expect(await rowsAt(learnerA, noon(0), 'select id from public.study_sessions')).toEqual([])
    expect(
      await rowsAt(learnerA, noon(0), 'select id from public.my_study_sessions($1, $2)', [
        day(-30),
        day(30),
      ]),
    ).toEqual([])
    const changed = await asLearnerAt(learnerA, noon(0), async (tx) => {
      const updated = await tx.query(
        "update public.study_sessions set activity = 'Mine' where id = $1",
        [sessionB],
      )
      const deleted = await tx.query('delete from public.study_sessions where id = $1', [sessionB])
      return [updated.affectedRows, deleted.affectedRows]
    })
    expect(changed).toEqual([0, 0])
    await expect(
      rowsAt(
        learnerA,
        noon(0),
        `insert into public.study_sessions (learner_id, activity, starts_at, duration_minutes)
         values ($1, 'Not mine', $2, 30)`,
        [learnerB, noon(0)],
      ),
    ).rejects.toThrow(/row-level security/)
    await expectCode(complete(learnerA, sessionB, noon(0)), 'not_found')
    await expectCode(
      rowsAt(learnerA, noon(0), 'select public.accept_session_proposal($1)', [sessionB]),
      'not_found',
    )
    await expectCode(
      rowsAt(learnerA, noon(0), 'select public.reject_session_proposal($1)', [sessionB]),
      'not_found',
    )
    expect(await rowsAt(learnerB, noon(0), 'select activity from public.study_sessions')).toEqual([
      { activity: 'Past paper 2019' },
    ])
  })
})

describe('my_study_sessions(): Today, Week and Month by South African day', () => {
  it('places each session on its South African day, in time order, proposals included', async () => {
    const learner = await newLearner('planner.read')
    const lateEvening = await insertSession(learner, { starts_at: sast(day(0), '23:30') })
    const afterMidnight = await insertSession(learner, { starts_at: sast(day(1), '00:30') })
    const morning = await insertSession(learner, { starts_at: sast(day(0), '06:00') })
    const nextMonth = await insertSession(learner, { starts_at: sast(day(40), '15:00') })
    const proposal = await asService(db, (tx) =>
      tx.query<{ id: string }>(
        `insert into public.study_sessions
           (learner_id, activity, starts_at, duration_minutes, source)
         values ($1, 'Suggested revision', $2, 30, 'ai') returning id`,
        [learner, sast(day(0), '16:00')],
      ),
    )

    const today = await rowsAt<{ id: string; on_date: string; start_time: string }>(
      learner,
      noon(0),
      'select id, on_date::text, start_time::text from public.my_study_sessions($1, $1)',
      [day(0)],
    )
    expect(today).toEqual([
      { id: morning, on_date: day(0), start_time: '06:00:00' },
      { id: proposal.rows[0]!.id, on_date: day(0), start_time: '16:00:00' },
      { id: lateEvening, on_date: day(0), start_time: '23:30:00' },
    ])

    const week = await rowsAt<{ id: string; on_date: string }>(
      learner,
      noon(0),
      'select id, on_date::text from public.my_study_sessions($1, $2)',
      [day(-2), day(4)],
    )
    expect(week.map((row) => row.id)).toEqual([
      morning,
      proposal.rows[0]!.id,
      lateEvening,
      afterMidnight,
    ])
    expect(week.at(-1)?.on_date).toBe(day(1))

    const month = await rowsAt<{ id: string }>(
      learner,
      noon(0),
      'select id from public.my_study_sessions($1, $2)',
      [day(-9), day(82)],
    )
    expect(month.map((row) => row.id)).toContain(nextMonth)
  })

  it('refuses a missing range, an end before the start and more than 92 days', async () => {
    const learner = await newLearner('planner.range')
    for (const [from, to] of [
      [null, day(0)],
      [day(0), null],
      [day(1), day(0)],
      [day(0), day(92)],
    ]) {
      await expectCode(
        rowsAt(learner, noon(0), 'select * from public.my_study_sessions($1, $2)', [from, to]),
        'invalid_input',
      )
    }
    expect(
      await rowsAt(learner, noon(0), 'select * from public.my_study_sessions($1, $2)', [
        day(0),
        day(91),
      ]),
    ).toEqual([])
    await expect(
      asAnon(db, (tx) => tx.query('select * from public.my_study_sessions($1, $1)', [day(0)])),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('complete_study_session(): completing goes through the streak', () => {
  it('records the day with the duration as minutes and returns the streak, once', async () => {
    const learner = await newLearner('complete.session')
    const id = await insertSession(learner, { duration_minutes: 50 })
    await insertSession(learner, { starts_at: sast(day(0), '18:00') })

    const result = await complete(learner, id, noon(0))
    expect(result).toEqual({
      session_id: id,
      status: 'completed',
      completed_at: new Date(noon(0)),
      current_streak: 1,
      longest_streak: 1,
      last_active_on: day(0),
      milestone: null,
      sessions_today: 2,
      sessions_done_today: 1,
    })
    expect(await activityOf(learner)).toEqual([
      { activity_on: day(0), kind: 'session', minutes: 50 },
    ])

    const again = await complete(learner, id, sast(day(0), '13:00'))
    expect(again.completed_at).toEqual(new Date(noon(0)))
    expect(await activityOf(learner)).toHaveLength(1)
  })

  it('uncompletes on the same day and takes the activity back out', async () => {
    const learner = await newLearner('uncomplete.session')
    await pastActivity(learner, [day(-1)])
    const id = await insertSession(learner)
    expect((await complete(learner, id, noon(0))).current_streak).toBe(2)

    const undone = await complete(learner, id, sast(day(0), '20:00'), false)
    expect(undone).toEqual(
      expect.objectContaining({
        status: 'planned',
        completed_at: null,
        current_streak: 1,
        last_active_on: day(-1),
        sessions_done_today: 0,
      }),
    )
    expect(await activityOf(learner)).toEqual([{ activity_on: day(-1), kind: 'task', minutes: 30 }])
    expect((await complete(learner, id, sast(day(0), '20:05'), false)).status).toBe('planned')
  })

  it('does not complete a session on a later day, or a proposal that is not accepted', async () => {
    const learner = await newLearner('complete.future')
    const tomorrow = await insertSession(learner, { starts_at: sast(day(1), '00:30') })
    await expectCode(complete(learner, tomorrow, sast(day(0), '23:30')), 'not_allowed')
    expect((await complete(learner, tomorrow, sast(day(1), '00:10'))).status).toBe('completed')

    const earlier = await insertSession(learner, { starts_at: sast(day(-3), '09:00') })
    expect((await complete(learner, earlier, sast(day(1), '08:00'))).status).toBe('completed')
    expect(await activityOf(learner)).toEqual([
      { activity_on: day(1), kind: 'session', minutes: 45 },
      { activity_on: day(1), kind: 'session', minutes: 45 },
    ])
  })

  it('keeps a completed session as it was, except the notes, and keeps the activity on delete', async () => {
    const learner = await newLearner('complete.frozen')
    const id = await insertSession(learner, { subject_id: subjectIds.MATH })
    await complete(learner, id, noon(0))
    for (const [column, value] of [
      ['duration_minutes', 90],
      ['starts_at', sast(day(0), '10:00')],
      ['activity', 'Something else'],
      ['subject_id', subjectIds.PHSC],
    ] as const) {
      await expectCode(
        rowsAt(learner, noon(0), `update public.study_sessions set ${column} = $2 where id = $1`, [
          id,
          value,
        ]),
        'not_allowed',
      )
    }
    await rowsAt(
      learner,
      noon(0),
      "update public.study_sessions set notes = 'Finished question 4' where id = $1",
      [id],
    )
    await rowsAt(learner, noon(0), 'delete from public.study_sessions where id = $1', [id])
    expect(await activityOf(learner)).toEqual([
      { activity_on: day(0), kind: 'session', minutes: 45 },
    ])
  })

  it('answers with stable codes', async () => {
    const learner = await newLearner('complete.codes')
    await expectCode(
      complete(learner, '00000000-0000-4000-8000-000000000000', noon(0)),
      'not_found',
    )
    await expectCode(
      rowsAt(learner, noon(0), 'select * from public.complete_study_session(null)'),
      'invalid_input',
    )
    await expectCode(
      rowsAt(learner, noon(0), 'select * from public.complete_study_session($1, null)', [
        await insertSession(learner),
      ]),
      'invalid_input',
    )
    const minor = await createMinorLearner(db, email('complete.minor'))
    await expectCode(
      complete(minor, '00000000-0000-4000-8000-000000000000', noon(0)),
      'consent_required',
    )
    await expect(
      asAnon(db, (tx) =>
        tx.query('select * from public.complete_study_session($1)', [
          '00000000-0000-4000-8000-000000000000',
        ]),
      ),
    ).rejects.toThrow(/permission denied/)
  })
})

// ---------------------------------------------------------------------------
// Proposals: starter plan (template) and the future Study Planner Agent (ai)
// ---------------------------------------------------------------------------

interface Slot {
  starts_at?: unknown
  duration_minutes?: unknown
  activity?: unknown
  subject_id?: unknown
  [key: string]: unknown
}

function starterPlan(learnerId: string, slots: unknown, now = noon(0)) {
  return rowsAt<{ id: string; source: string; status: string; activity: string }>(
    learnerId,
    now,
    'select id, source, status, activity from public.create_starter_plan($1)',
    [JSON.stringify(slots)],
  )
}

const slot = (overrides: Slot = {}): Slot => ({
  starts_at: sast(day(1), '16:00'),
  duration_minutes: 45,
  activity: 'Study session',
  ...overrides,
})

describe('create_starter_plan(): template proposals', () => {
  it('saves the slots as template proposals in time order, and replaces waiting ones on a new call', async () => {
    const learner = await newLearner('starter.plan')
    const first = await starterPlan(learner, [
      slot({ starts_at: sast(day(2), '16:00') }),
      slot({ starts_at: '2027-03-11T14:00:00Z', subject_id: subjectIds.MATH }),
    ])
    expect(first).toEqual([
      expect.objectContaining({ source: 'template', status: 'proposed' }),
      expect.objectContaining({ source: 'template', status: 'proposed' }),
    ])

    const accepted = first[0]!.id
    await rowsAt(learner, noon(0), 'select public.accept_session_proposal($1)', [accepted])
    const second = await starterPlan(learner, [
      slot({ starts_at: sast(day(3), '18:00'), activity: 'Evening revision' }),
    ])
    expect(second).toEqual([
      expect.objectContaining({ status: 'proposed', activity: 'Evening revision' }),
    ])

    const all = await rowsAt<{ id: string; status: string }>(
      learner,
      noon(0),
      'select id, status from public.study_sessions order by starts_at',
    )
    expect(all).toEqual([
      { id: accepted, status: 'planned' },
      { id: second[0]!.id, status: 'proposed' },
    ])
  })

  it('refuses slots that are not exactly right, and saves nothing', async () => {
    const learner = await newLearner('starter.invalid', ['MATH'])
    const cases: unknown[] = [
      [],
      {},
      'slots',
      Array.from({ length: 29 }, () => slot()),
      [slot({ colour: 'blue' })],
      [{ starts_at: sast(day(1), '16:00'), duration_minutes: 45 }],
      [slot({ starts_at: '2027-03-11 16:00' })],
      [slot({ starts_at: 'tomorrow' })],
      [slot({ starts_at: '2027-02-30T16:00:00+02:00' })],
      [slot({ starts_at: sast(day(0), '11:00') })],
      [slot({ starts_at: sast(day(28), '09:00') })],
      [slot({ duration_minutes: 4 })],
      [slot({ duration_minutes: 601 })],
      [slot({ duration_minutes: 45.5 })],
      [slot({ duration_minutes: '45' })],
      [slot({ activity: '  ' })],
      [slot({ activity: 7 })],
      [slot({ subject_id: 'maths' })],
      [slot({ subject_id: subjectIds.PHSC })],
      [slot(), slot({ duration_minutes: 0 })],
    ]
    for (const slots of cases) {
      await expectCode(starterPlan(learner, slots), 'invalid_input')
    }
    expect(await rowsAt(learner, noon(0), 'select id from public.study_sessions')).toEqual([])

    expect(
      await starterPlan(learner, [
        slot({ starts_at: sast(day(27), '20:00'), subject_id: null }),
        slot({ starts_at: sast(day(0), '12:30'), subject_id: subjectIds.MATH }),
      ]),
    ).toHaveLength(2)
  })

  it('needs consent and a signed-in caller', async () => {
    const minor = await createMinorLearner(db, email('starter.minor'))
    await expectCode(starterPlan(minor, [slot()]), 'consent_required')
    await expect(
      asAnon(db, (tx) => tx.query('select * from public.create_starter_plan($1)', ['[]'])),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('proposals: the learner accepts or rejects, and only accepted sessions count', () => {
  async function aiProposal(learnerId: string, startsAt = sast(day(0), '09:00')) {
    const result = await asService(db, (tx) =>
      tx.query<{ id: string; status: string }>(
        `insert into public.study_sessions
           (learner_id, activity, starts_at, duration_minutes, source, status)
         values ($1, 'Suggested practice', $2, 30, 'ai', 'planned') returning id, status`,
        [learnerId, startsAt],
      ),
    )
    return result.rows[0]!
  }

  it('makes every ai row a proposal, even when the service asks for planned', async () => {
    const learner = await newLearner('proposal.ai')
    expect((await aiProposal(learner)).status).toBe('proposed')
  })

  it('does not count a proposal for the streak or for today until it is accepted and completed', async () => {
    const learner = await newLearner('proposal.counts')
    const proposal = await aiProposal(learner)
    const own = await insertSession(learner)
    await expectCode(complete(learner, proposal.id, noon(0)), 'not_allowed')
    expect(await activityOf(learner)).toEqual([])
    expect(await complete(learner, own, noon(0))).toEqual(
      expect.objectContaining({ sessions_today: 1, sessions_done_today: 1 }),
    )

    const accepted = await oneAt<{ id: string; status: string; source: string }>(
      learner,
      noon(0),
      'select id, status, source from public.accept_session_proposal($1)',
      [proposal.id],
    )
    expect(accepted).toEqual({ id: proposal.id, status: 'planned', source: 'ai' })
    expect(await complete(learner, proposal.id, noon(0))).toEqual(
      expect.objectContaining({ status: 'completed', sessions_today: 2, sessions_done_today: 2 }),
    )
  })

  it('accepts once, is fine to repeat, and never accepts a session the learner wrote', async () => {
    const learner = await newLearner('proposal.accept')
    const proposal = await aiProposal(learner)
    await rowsAt(learner, noon(0), 'select public.accept_session_proposal($1)', [proposal.id])
    expect(
      await oneAt(learner, noon(0), 'select status from public.accept_session_proposal($1)', [
        proposal.id,
      ]),
    ).toEqual({ status: 'planned' })
    await expectCode(
      rowsAt(learner, noon(0), 'select public.accept_session_proposal($1)', [
        await insertSession(learner),
      ]),
      'not_allowed',
    )
    await expectCode(
      rowsAt(learner, noon(0), 'select public.accept_session_proposal(null)'),
      'invalid_input',
    )
    const minor = await createMinorLearner(db, email('proposal.minor'))
    await expectCode(
      rowsAt(minor, noon(0), 'select public.accept_session_proposal($1)', [proposal.id]),
      'consent_required',
    )
  })

  it('rejects a proposal by deleting it, and refuses to reject an accepted session', async () => {
    const learner = await newLearner('proposal.reject')
    const rejected = await aiProposal(learner)
    const kept = await aiProposal(learner)
    await rowsAt(learner, noon(0), 'select public.reject_session_proposal($1)', [rejected.id])
    await rowsAt(learner, noon(0), 'select public.accept_session_proposal($1)', [kept.id])
    await expectCode(
      rowsAt(learner, noon(0), 'select public.reject_session_proposal($1)', [kept.id]),
      'not_allowed',
    )
    await expectCode(
      rowsAt(learner, noon(0), 'select public.reject_session_proposal($1)', [rejected.id]),
      'not_found',
    )
    expect(await rowsAt(learner, noon(0), 'select id from public.study_sessions')).toEqual([
      { id: kept.id },
    ])
  })

  it('lets the learner edit a proposal before accepting it, keeping its source', async () => {
    const learner = await newLearner('proposal.edit')
    const proposal = await aiProposal(learner)
    await rowsAt(
      learner,
      noon(0),
      'update public.study_sessions set duration_minutes = 60, starts_at = $2 where id = $1',
      [proposal.id, sast(day(0), '17:00')],
    )
    expect(
      await oneAt(
        learner,
        noon(0),
        'select duration_minutes, status, source from public.study_sessions where id = $1',
        [proposal.id],
      ),
    ).toEqual({ duration_minutes: 60, status: 'proposed', source: 'ai' })
  })
})

// ---------------------------------------------------------------------------
// Streak engine hardened: time zones and missed days
// ---------------------------------------------------------------------------

describe('streak engine: South African days, missed days and celebrations', () => {
  it('counts 23:30 and 00:30 South African time as two days, not one UTC day', async () => {
    const learner = await newLearner('streak.midnight')
    const evening = await insertSession(learner, { starts_at: sast(day(0), '22:00') })
    const night = await insertSession(learner, { starts_at: sast(day(1), '00:15') })

    expect(await complete(learner, evening, sast(day(0), '23:30'))).toEqual(
      expect.objectContaining({ current_streak: 1, last_active_on: day(0) }),
    )
    // 00:30 in South Africa is 22:30 UTC on the same UTC date as 23:30 the night before.
    expect(await complete(learner, night, sast(day(1), '00:30'))).toEqual(
      expect.objectContaining({ current_streak: 2, longest_streak: 2, last_active_on: day(1) }),
    )
    expect(await activityOf(learner)).toEqual([
      { activity_on: day(0), kind: 'session', minutes: 45 },
      { activity_on: day(1), kind: 'session', minutes: 45 },
    ])
    expect(await summaryAt(learner, sast(day(1), '00:31'))).toEqual({
      today: day(1),
      current_streak: 2,
      longest_streak: 2,
    })
  })

  it('records a task tick on the South African day too', async () => {
    const learner = await newLearner('streak.task.midnight')
    const task = await oneAt<{ id: string }>(
      learner,
      sast(day(1), '00:30'),
      `insert into public.study_tasks (learner_id, title, due_on) values ($1, 'Revise', $2)
       returning id`,
      [learner, day(1)],
    )
    const ticked = await oneAt<{ last_active_on: string; tasks_today: number }>(
      learner,
      sast(day(1), '00:30'),
      'select last_active_on::text, tasks_today from public.complete_study_task($1)',
      [task.id],
    )
    expect(ticked).toEqual({ last_active_on: day(1), tasks_today: 1 })
    expect(await activityOf(learner)).toEqual([{ activity_on: day(1), kind: 'task', minutes: 0 }])
  })

  it('does not let a completion from before midnight be undone after midnight', async () => {
    const learner = await newLearner('streak.midnight.undo')
    const id = await insertSession(learner, { starts_at: sast(day(0), '21:00') })
    await complete(learner, id, sast(day(0), '23:30'))
    await expectCode(complete(learner, id, sast(day(1), '00:30'), false), 'not_allowed')
    expect(await activityOf(learner)).toEqual([
      { activity_on: day(0), kind: 'session', minutes: 45 },
    ])
  })

  it('shows 0 once a day is missed, without any new activity, and keeps the longest run', async () => {
    const learner = await newLearner('streak.missed')
    await pastActivity(learner, [day(-3), day(-2), day(-1)])
    const id = await insertSession(learner)
    expect((await complete(learner, id, noon(0))).current_streak).toBe(4)

    expect(await summaryAt(learner, sast(day(1), '23:59'))).toEqual(
      expect.objectContaining({ current_streak: 4, longest_streak: 4 }),
    )
    expect(await summaryAt(learner, sast(day(2), '00:01'))).toEqual(
      expect.objectContaining({ current_streak: 0, longest_streak: 4 }),
    )
    expect(await summaryAt(learner, noon(2))).toEqual({
      today: day(2),
      current_streak: 0,
      longest_streak: 4,
    })

    const restart = await insertSession(learner, { starts_at: sast(day(2), '08:00') })
    expect(await complete(learner, restart, noon(2))).toEqual(
      expect.objectContaining({ current_streak: 1, longest_streak: 4, milestone: null }),
    )
  })

  it("shortens the run when the day's only activity is undone, and breaks it the next day", async () => {
    const learner = await newLearner('streak.undo.only')
    await pastActivity(learner, [day(-2), day(-1)])
    const id = await insertSession(learner)
    expect((await complete(learner, id, noon(0))).current_streak).toBe(3)

    expect(await complete(learner, id, sast(day(0), '21:00'), false)).toEqual(
      expect.objectContaining({ current_streak: 2, longest_streak: 2, last_active_on: day(-1) }),
    )
    expect(await summaryAt(learner, sast(day(0), '21:01'))).toEqual(
      expect.objectContaining({ current_streak: 2 }),
    )
    // The next day, yesterday (day 0) has no activity, so the run is broken.
    expect(await summaryAt(learner, noon(1))).toEqual(
      expect.objectContaining({ current_streak: 0, longest_streak: 2 }),
    )
  })

  it('never lowers the longest run below a run that still exists', async () => {
    const learner = await newLearner('streak.longest')
    await pastActivity(learner, [day(-10), day(-9), day(-8), day(-7), day(-6), day(-1)])
    const id = await insertSession(learner)
    expect(await complete(learner, id, noon(0))).toEqual(
      expect.objectContaining({ current_streak: 2, longest_streak: 5 }),
    )
    expect(await complete(learner, id, sast(day(0), '18:00'), false)).toEqual(
      expect.objectContaining({ current_streak: 1, longest_streak: 5 }),
    )

    // A current run that is the longest goes back to the longest run left after the undo.
    const second = await newLearner('streak.longest.current')
    await pastActivity(second, [day(-6), day(-5), day(-3), day(-2), day(-1)])
    const today = await insertSession(second)
    expect((await complete(second, today, noon(0))).longest_streak).toBe(4)
    expect(await complete(second, today, sast(day(0), '18:00'), false)).toEqual(
      expect.objectContaining({ current_streak: 3, longest_streak: 3 }),
    )
  })

  it('celebrates a milestone once per run, across sessions and tasks', async () => {
    const learner = await newLearner('streak.milestone')
    await pastActivity(learner, [day(-2), day(-1)])
    const session = await insertSession(learner)
    const task = await oneAt<{ id: string }>(
      learner,
      noon(0),
      `insert into public.study_tasks (learner_id, title, due_on) values ($1, 'Revise', $2)
       returning id`,
      [learner, day(0)],
    )

    expect(await complete(learner, session, noon(0))).toEqual(
      expect.objectContaining({ current_streak: 3, milestone: 3 }),
    )
    expect(await complete(learner, session, sast(day(0), '12:05'), false)).toEqual(
      expect.objectContaining({ current_streak: 2, milestone: null }),
    )
    const tick = await oneAt<{ current_streak: number; milestone: number | null }>(
      learner,
      sast(day(0), '12:10'),
      'select current_streak, milestone from public.complete_study_task($1)',
      [task.id],
    )
    expect(tick).toEqual({ current_streak: 3, milestone: null })
    expect(await complete(learner, session, sast(day(0), '12:15'))).toEqual(
      expect.objectContaining({ current_streak: 3, milestone: null }),
    )

    // Two more days reach 5 in the same run, which is a new milestone.
    const dayOne = await insertSession(learner, { starts_at: sast(day(1), '09:00') })
    expect((await complete(learner, dayOne, noon(1))).milestone).toBeNull()
    const dayTwo = await insertSession(learner, { starts_at: sast(day(2), '09:00') })
    expect(await complete(learner, dayTwo, noon(2))).toEqual(
      expect.objectContaining({ current_streak: 5, milestone: 5 }),
    )

    // After a missed day, a new run celebrates 3 again.
    for (const offset of [4, 5, 6]) {
      const next = await insertSession(learner, { starts_at: sast(day(offset), '09:00') })
      const result = await complete(learner, next, noon(offset))
      expect(result.milestone, `day ${offset}`).toBe(offset === 6 ? 3 : null)
    }
  })

  it('shows a linked parent the streak by the same clock', async () => {
    const learner = await newLearner('streak.parent')
    const parent = await createAdultLearner(db, email('streak.parent.parent'))
    await db.query(
      `insert into public.parent_links (learner_id, parent_id, status, initiated_by)
       values ($1, $2, 'active', $1)`,
      [learner, parent],
    )
    await complete(learner, await insertSession(learner), noon(0))
    const read = (now: string) =>
      oneAt<{ current_streak: number; minutes_last_7_days: number }>(
        parent,
        now,
        'select current_streak, minutes_last_7_days from public.parent_learner_summary($1)',
        [learner],
      )
    expect(await read(noon(1))).toEqual({ current_streak: 1, minutes_last_7_days: 45 })
    expect(await read(noon(2))).toEqual({ current_streak: 0, minutes_last_7_days: 45 })
  })
})
