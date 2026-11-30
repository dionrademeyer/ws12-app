// @vitest-environment node
// Sprint 3 database rules: exam date order, study tasks, streaks, Tip of the Day,
// notifications and the dashboard summary (docs/api-contract.md).
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  asAnon,
  asUser,
  createAdultLearner,
  createMinorLearner,
  createParent,
  createTestDatabase,
  type Tx,
} from './harness.ts'

let db: PGlite
// Today in South Africa, as the database sees it, and offsets from it as YYYY-MM-DD.
let today: string

beforeAll(async () => {
  db = await createTestDatabase({ seed: true })
  const result = await db.query<{ today: string }>(
    "select ((now() at time zone 'Africa/Johannesburg')::date)::text as today",
  )
  today = result.rows[0]!.today
})

function day(offset: number): string {
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

afterAll(async () => {
  await db.close()
})

let emailCounter = 0
function email(label: string): string {
  emailCounter += 1
  return `${label}.${emailCounter}@example.test`
}

async function rows<T>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await asUser(db, userId, (tx) => tx.query<T>(sql, params))
  return result.rows
}

async function call(userId: string, sql: string, params: unknown[] = []): Promise<void> {
  await asUser(db, userId, (tx) => tx.query(sql, params))
}

function expectCode(work: Promise<unknown>, code: string) {
  return expect(work).rejects.toThrow(new RegExp(`^${code}$`))
}

describe('learner_exam_dates: the trial is before the final', () => {
  let learner: string
  let mathsId: string

  beforeAll(async () => {
    learner = await createAdultLearner(db, email('exam.order'))
    const maths = await db.query<{ id: string }>(
      "select id from public.subjects where code = 'MATH'",
    )
    mathsId = maths.rows[0]!.id
  })

  async function datesOf(userId: string) {
    return rows<{ kind: string; subject: string | null; starts_on: string }>(
      userId,
      `select kind, subject_id::text as subject, starts_on::text
       from public.learner_exam_dates order by subject_id nulls first, kind desc`,
    )
  }

  async function clear() {
    await db.query('delete from public.learner_exam_dates where learner_id = $1', [learner])
  }

  function insertDate(tx: Tx, kind: string, date: string, subjectId: string | null = null) {
    return tx.query(
      `insert into public.learner_exam_dates (learner_id, kind, subject_id, starts_on)
       values ($1, $2, $3, $4)`,
      [learner, kind, subjectId, date],
    )
  }

  it('refuses a trial after the final when the final is written first', async () => {
    await clear()
    await asUser(db, learner, (tx) => insertDate(tx, 'final', '2027-10-25'))
    await expectCode(
      asUser(db, learner, (tx) => insertDate(tx, 'trial', '2027-11-01')),
      'invalid_input',
    )
    expect(await datesOf(learner)).toEqual([
      { kind: 'final', subject: null, starts_on: '2027-10-25' },
    ])
  })

  it('refuses a final before the trial when the trial is written first', async () => {
    await clear()
    await asUser(db, learner, (tx) => insertDate(tx, 'trial', '2027-08-23'))
    await expectCode(
      asUser(db, learner, (tx) => insertDate(tx, 'final', '2027-08-01')),
      'invalid_input',
    )
    expect(await datesOf(learner)).toEqual([
      { kind: 'trial', subject: null, starts_on: '2027-08-23' },
    ])
  })

  it('refuses both orders inside one transaction, and the same day for both', async () => {
    await clear()
    await expectCode(
      asUser(db, learner, async (tx) => {
        await insertDate(tx, 'final', '2027-10-25')
        await insertDate(tx, 'trial', '2027-10-26')
      }),
      'invalid_input',
    )
    await expectCode(
      asUser(db, learner, async (tx) => {
        await insertDate(tx, 'trial', '2027-10-25')
        await insertDate(tx, 'final', '2027-10-25')
      }),
      'invalid_input',
    )
    expect(await datesOf(learner)).toEqual([])
  })

  it('refuses an update that moves the trial past the final, or the final before the trial', async () => {
    await clear()
    await asUser(db, learner, async (tx) => {
      await insertDate(tx, 'trial', '2027-08-23')
      await insertDate(tx, 'final', '2027-10-25')
    })
    await expectCode(
      call(
        learner,
        "update public.learner_exam_dates set starts_on = '2027-12-01' where kind = 'trial'",
      ),
      'invalid_input',
    )
    await expectCode(
      call(
        learner,
        "update public.learner_exam_dates set starts_on = '2027-08-01' where kind = 'final'",
      ),
      'invalid_input',
    )
    expect(await datesOf(learner)).toEqual([
      { kind: 'trial', subject: null, starts_on: '2027-08-23' },
      { kind: 'final', subject: null, starts_on: '2027-10-25' },
    ])
  })

  it('allows moving both dates in one transaction, even when the halfway state is out of order', async () => {
    await clear()
    await asUser(db, learner, async (tx) => {
      await insertDate(tx, 'trial', '2027-08-23')
      await insertDate(tx, 'final', '2027-10-25')
    })
    await asUser(db, learner, async (tx) => {
      await tx.query(
        "update public.learner_exam_dates set starts_on = '2027-11-01' where kind = 'trial'",
      )
      await tx.query(
        "update public.learner_exam_dates set starts_on = '2027-12-01' where kind = 'final'",
      )
    })
    expect(await datesOf(learner)).toEqual([
      { kind: 'trial', subject: null, starts_on: '2027-11-01' },
      { kind: 'final', subject: null, starts_on: '2027-12-01' },
    ])
  })

  it('checks a subject trial against the same subject final only', async () => {
    await clear()
    await asUser(db, learner, async (tx) => {
      await insertDate(tx, 'final', '2027-10-25')
      await insertDate(tx, 'trial', '2027-10-30', mathsId)
    })
    await expectCode(
      asUser(db, learner, (tx) => insertDate(tx, 'final', '2027-10-29', mathsId)),
      'invalid_input',
    )
    await asUser(db, learner, (tx) => insertDate(tx, 'final', '2027-11-05', mathsId))
    expect(await datesOf(learner)).toHaveLength(3)
  })

  it('still lets update_profile replace both dates with later ones', async () => {
    await clear()
    await call(learner, 'select public.update_profile($1)', [
      {
        exam_dates: [
          { kind: 'trial', date: '2027-08-23' },
          { kind: 'final', date: '2027-10-25' },
        ],
      },
    ])
    await call(learner, 'select public.update_profile($1)', [
      {
        exam_dates: [
          { kind: 'trial', date: '2027-11-01' },
          { kind: 'final', date: '2027-12-01' },
        ],
      },
    ])
    expect(await datesOf(learner)).toEqual([
      { kind: 'trial', subject: null, starts_on: '2027-11-01' },
      { kind: 'final', subject: null, starts_on: '2027-12-01' },
    ])
  })
})

// ---------------------------------------------------------------------------
// Study tasks and streaks
// ---------------------------------------------------------------------------

interface TaskResult {
  task_id: string
  completed_at: string | null
  current_streak: number
  longest_streak: number
  last_active_on: string | null
  milestone: number | null
  tasks_today: number
  tasks_done_today: number
}

async function addTask(
  learner: string,
  fields: { title?: string; due_on?: string; start_time?: string; end_time?: string } = {},
): Promise<string> {
  const result = await rows<{ id: string }>(
    learner,
    `insert into public.study_tasks (learner_id, title, due_on, start_time, end_time)
     values ($1, $2, $3, $4, $5) returning id`,
    [
      learner,
      fields.title ?? 'Maths past paper',
      fields.due_on ?? today,
      fields.start_time ?? null,
      fields.end_time ?? null,
    ],
  )
  return result[0]!.id
}

async function tick(learner: string, taskId: string, done = true): Promise<TaskResult> {
  const result = await rows<TaskResult>(
    learner,
    `select task_id, completed_at::text, current_streak, longest_streak, last_active_on::text,
       milestone, tasks_today, tasks_done_today
     from public.complete_study_task($1, $2)`,
    [taskId, done],
  )
  return result[0]!
}

// Activity on earlier days, written as the server would have written it on those days.
async function pastActivity(learner: string, offsets: number[]) {
  for (const offset of offsets) {
    await db.query(
      `insert into public.study_activity (learner_id, activity_on, kind, minutes)
       values ($1, $2, 'task', 30)`,
      [learner, day(offset)],
    )
  }
}

async function activityOf(learner: string) {
  const result = await db.query<{ activity_on: string; kind: string; minutes: number }>(
    `select activity_on::text, kind, minutes from public.study_activity
     where learner_id = $1 order by activity_on`,
    [learner],
  )
  return result.rows
}

describe('study tasks: learners create, edit and delete their own', () => {
  let learner: string

  beforeAll(async () => {
    learner = await createAdultLearner(db, email('tasks'))
  })

  it("creates, edits and deletes a task for today, and reads only the learner's own", async () => {
    const id = await addTask(learner, { start_time: '09:00', end_time: '10:30' })
    await call(
      learner,
      `update public.study_tasks
       set title = 'Physics revision', start_time = '14:00', end_time = '15:00'
       where id = $1`,
      [id],
    )
    expect(
      await rows(
        learner,
        'select title, due_on::text, start_time::text, end_time::text from public.study_tasks',
      ),
    ).toEqual([
      { title: 'Physics revision', due_on: today, start_time: '14:00:00', end_time: '15:00:00' },
    ])
    await call(learner, 'delete from public.study_tasks where id = $1', [id])
    expect(await rows(learner, 'select id from public.study_tasks')).toEqual([])
  })

  it('does not let a client set completed_at directly, so ticking always goes through the streak', async () => {
    const id = await addTask(learner)
    await expect(
      call(learner, 'update public.study_tasks set completed_at = now() where id = $1', [id]),
    ).rejects.toThrow(/permission denied/)
    await expect(
      call(
        learner,
        `insert into public.study_tasks (learner_id, title, due_on, completed_at)
         values ($1, 'Done already', $2, now())`,
        [learner, today],
      ),
    ).rejects.toThrow(/permission denied/)
    await expect(
      call(learner, 'update public.study_tasks set learner_id = learner_id where id = $1', [id]),
    ).rejects.toThrow(/permission denied/)
  })

  it('refuses a blank title, an end time before the start, and a session of another learner', async () => {
    await expect(addTask(learner, { title: '   ' })).rejects.toThrow(/study_tasks_title_not_blank/)
    await expect(addTask(learner, { start_time: '10:00', end_time: '09:00' })).rejects.toThrow(
      /study_tasks_end_after_start/,
    )

    const other = await createAdultLearner(db, email('tasks.other'))
    const session = await db.query<{ id: string }>(
      `insert into public.study_sessions (learner_id, activity, starts_at, duration_minutes)
       values ($1, 'Revise', now(), 30) returning id`,
      [other],
    )
    const otherSession = session.rows[0]!.id
    await expectCode(
      call(
        learner,
        `insert into public.study_tasks (learner_id, title, due_on, session_id)
         values ($1, 'Borrowed session', $2, $3)`,
        [learner, today, otherSession],
      ),
      'invalid_input',
    )
    const own = await rows<{ id: string }>(
      learner,
      `insert into public.study_sessions (learner_id, activity, starts_at, duration_minutes)
       values ($1, 'Revise', now(), 30) returning id`,
      [learner],
    )
    const taskId = await addTask(learner)
    await call(learner, 'update public.study_tasks set session_id = $2 where id = $1', [
      taskId,
      own[0]!.id,
    ])
    await expectCode(
      call(learner, 'update public.study_tasks set session_id = $2 where id = $1', [
        taskId,
        otherSession,
      ]),
      'invalid_input',
    )
  })

  it('needs consent: a minor without consent cannot add or tick tasks', async () => {
    const minor = await createMinorLearner(db, email('tasks.minor'))
    await expect(addTask(minor)).rejects.toThrow(/row-level security/)
    const task = await db.query<{ id: string }>(
      "insert into public.study_tasks (learner_id, title, due_on) values ($1, 'Task', $2) returning id",
      [minor, today],
    )
    await expectCode(tick(minor, task.rows[0]!.id), 'consent_required')
  })
})

describe('complete_study_task(): ticking updates the streak from real activity', () => {
  it('records the day in South African time with minutes from the task times, once', async () => {
    const learner = await createAdultLearner(db, email('tick'))
    const first = await addTask(learner, { start_time: '09:00', end_time: '10:30' })
    await addTask(learner)

    const result = await tick(learner, first)
    expect(result).toEqual({
      task_id: first,
      completed_at: expect.any(String),
      current_streak: 1,
      longest_streak: 1,
      last_active_on: today,
      milestone: null,
      tasks_today: 2,
      tasks_done_today: 1,
    })
    expect(await activityOf(learner)).toEqual([{ activity_on: today, kind: 'task', minutes: 90 }])

    const again = await tick(learner, first)
    expect(again.completed_at).toBe(result.completed_at)
    expect(await activityOf(learner)).toHaveLength(1)

    const streak = await rows(
      learner,
      'select current_length, longest_length, last_active_on::text from public.streaks',
    )
    expect(streak).toEqual([{ current_length: 1, longest_length: 1, last_active_on: today }])
  })

  it('unticks a task ticked today and takes the activity back out', async () => {
    const learner = await createAdultLearner(db, email('untick'))
    await pastActivity(learner, [-1])
    const id = await addTask(learner)
    expect((await tick(learner, id)).current_streak).toBe(2)

    const undone = await tick(learner, id, false)
    expect(undone).toEqual(
      expect.objectContaining({
        completed_at: null,
        current_streak: 1,
        last_active_on: day(-1),
        tasks_done_today: 0,
      }),
    )
    expect(await activityOf(learner)).toEqual([{ activity_on: day(-1), kind: 'task', minutes: 30 }])
    expect((await tick(learner, id, false)).completed_at).toBeNull()
  })

  it('does not let a task ticked on an earlier day be unticked', async () => {
    const learner = await createAdultLearner(db, email('untick.old'))
    const id = await addTask(learner, { due_on: day(-1) })
    await tick(learner, id)
    await db.query(
      "update public.study_tasks set completed_at = now() - interval '1 day' where id = $1",
      [id],
    )
    await expectCode(tick(learner, id, false), 'not_allowed')
  })

  it('returns each milestone when a tick reaches it, and only on the tick that reaches it', async () => {
    for (const length of [2, 3, 4, 5, 7, 14, 30, 60, 100, 101]) {
      const learner = await createAdultLearner(db, email(`milestone.${length}`))
      await pastActivity(
        learner,
        Array.from({ length: length - 1 }, (_, index) => -(index + 1)),
      )
      const result = await tick(learner, await addTask(learner))
      expect(result.current_streak, `length ${length}`).toBe(length)
      expect(result.milestone, `length ${length}`).toBe(
        [3, 5, 7, 14, 30, 60, 100].includes(length) ? length : null,
      )
      const second = await tick(learner, await addTask(learner))
      expect(second.milestone, `second tick at ${length}`).toBeNull()
    }
  })

  it('does not replay a milestone when a task is unticked and ticked again the same day', async () => {
    const learner = await createAdultLearner(db, email('milestone.replay'))
    await pastActivity(learner, [-2, -1])
    const first = await addTask(learner)
    const second = await addTask(learner)

    expect(await tick(learner, first)).toEqual(
      expect.objectContaining({ current_streak: 3, milestone: 3 }),
    )
    expect(await tick(learner, first, false)).toEqual(
      expect.objectContaining({ current_streak: 2, milestone: null }),
    )
    expect(await tick(learner, first)).toEqual(
      expect.objectContaining({ current_streak: 3, milestone: null }),
    )

    await tick(learner, first, false)
    expect(await tick(learner, second)).toEqual(
      expect.objectContaining({ current_streak: 3, milestone: null }),
    )
    await tick(learner, second, false)
    await tick(learner, first)
    expect(await tick(learner, second)).toEqual(
      expect.objectContaining({ current_streak: 3, milestone: null }),
    )

    const stored = await rows(
      learner,
      'select celebrated_milestone, celebrated_run_started_on::text from public.streaks',
    )
    expect(stored).toEqual([{ celebrated_milestone: 3, celebrated_run_started_on: day(-2) }])
  })

  it('celebrates a higher milestone in the same run, and the same milestone in a new run', async () => {
    const sameRun = await createAdultLearner(db, email('milestone.higher'))
    await pastActivity(sameRun, [-4, -3, -2, -1])
    await db.query(
      `insert into public.streaks
         (learner_id, current_length, longest_length, last_active_on,
          celebrated_milestone, celebrated_run_started_on)
       values ($1, 4, 4, $2, 3, $3)`,
      [sameRun, day(-1), day(-4)],
    )
    expect(await tick(sameRun, await addTask(sameRun))).toEqual(
      expect.objectContaining({ current_streak: 5, milestone: 5 }),
    )

    const newRun = await createAdultLearner(db, email('milestone.new.run'))
    await pastActivity(newRun, [-12, -11, -10, -2, -1])
    await db.query(
      `insert into public.streaks
         (learner_id, current_length, longest_length, last_active_on,
          celebrated_milestone, celebrated_run_started_on)
       values ($1, 2, 3, $2, 3, $3)`,
      [newRun, day(-1), day(-12)],
    )
    expect(await tick(newRun, await addTask(newRun))).toEqual(
      expect.objectContaining({ current_streak: 3, longest_streak: 3, milestone: 3 }),
    )
  })

  it('starts again after a missed day and keeps the longest run', async () => {
    const learner = await createAdultLearner(db, email('broken'))
    await pastActivity(learner, [-9, -8, -7, -6, -5, -4, -2])
    const before = await rows<{ current_streak: number; longest_streak: number }>(
      learner,
      'select current_streak, longest_streak from public.my_dashboard_summary()',
    )
    expect(before).toEqual([{ current_streak: 0, longest_streak: 0 }])

    const result = await tick(learner, await addTask(learner))
    expect(result).toEqual(
      expect.objectContaining({ current_streak: 1, longest_streak: 6, milestone: null }),
    )
  })

  it('answers not_found for an unknown task and invalid_input for missing values', async () => {
    const learner = await createAdultLearner(db, email('tick.errors'))
    await expectCode(tick(learner, '00000000-0000-4000-8000-000000000000'), 'not_found')
    await expectCode(
      call(learner, 'select * from public.complete_study_task(null)'),
      'invalid_input',
    )
    await expectCode(
      call(learner, 'select * from public.complete_study_task($1, null)', [await addTask(learner)]),
      'invalid_input',
    )
    await expect(
      asAnon(db, (tx) =>
        tx.query('select * from public.complete_study_task($1)', [
          '00000000-0000-4000-8000-000000000000',
        ]),
      ),
    ).rejects.toThrow(/permission denied/)
  })

  it('keeps streaks and activity server-written', async () => {
    const learner = await createAdultLearner(db, email('server.only'))
    await expect(
      call(learner, 'insert into public.streaks (learner_id, current_length) values ($1, 100)', [
        learner,
      ]),
    ).rejects.toThrow(/permission denied/)
    await tick(learner, await addTask(learner))
    await expect(
      call(learner, 'update public.streaks set current_length = 100 where learner_id = $1', [
        learner,
      ]),
    ).rejects.toThrow(/permission denied/)
    await expect(
      call(learner, 'update public.streaks set celebrated_milestone = null where learner_id = $1', [
        learner,
      ]),
    ).rejects.toThrow(/permission denied/)
    for (const sql of [
      `insert into public.study_activity (learner_id, activity_on, kind) values ($1, '${day(-1)}', 'task')`,
      `update public.study_activity set activity_on = '${day(-3)}' where learner_id = $1`,
      'delete from public.study_activity where learner_id = $1',
    ]) {
      await expect(call(learner, sql, [learner]), sql).rejects.toThrow(/permission denied/)
    }
    expect(await activityOf(learner)).toHaveLength(1)
  })

  it("shows a linked parent today's streak, not a stale stored run", async () => {
    const learner = await createAdultLearner(db, email('parent.streak'))
    const parent = await createParent(db, email('parent.streak.parent'))
    await db.query(
      `insert into public.parent_links (learner_id, parent_id, status, initiated_by)
       values ($1, $2, 'active', $1)`,
      [learner, parent],
    )
    await db.query(
      `insert into public.streaks (learner_id, current_length, longest_length, last_active_on)
       values ($1, 5, 5, $2)`,
      [learner, day(-2)],
    )
    const stale = await rows<{ current_streak: number }>(
      parent,
      'select current_streak from public.parent_learner_summary($1)',
      [learner],
    )
    expect(stale).toEqual([{ current_streak: 0 }])

    await pastActivity(learner, [-1])
    await tick(learner, await addTask(learner))
    const live = await rows<{ current_streak: number }>(
      parent,
      'select current_streak from public.parent_learner_summary($1)',
      [learner],
    )
    expect(live).toEqual([{ current_streak: 2 }])
  })
})

// ---------------------------------------------------------------------------
// Tip of the Day. The tips below are test fixtures, not WS12 content.
// ---------------------------------------------------------------------------

describe('tip_of_the_day()', () => {
  let english: string
  let afrikaans: string

  async function tipOn(userId: string, date: string) {
    const result = await rows<{ tip_id: string; tip_text: string; language: string }>(
      userId,
      'select tip_id, tip_text, language from public.tip_of_the_day($1)',
      [date],
    )
    return result
  }

  beforeAll(async () => {
    english = await createAdultLearner(db, email('tips.en'))
    afrikaans = await createAdultLearner(db, email('tips.af'))
    await call(afrikaans, "select public.set_language('af')")
    await db.query(`
      insert into public.tips (text_en, text_af, status, starts_on) values
        ('Test fixture tip draft', null, 'draft', null),
        ('Test fixture tip retired', 'Toets retired', 'retired', null)
    `)
  })

  it('returns no row when there is no approved tip', async () => {
    expect(await tipOn(english, '2027-03-01')).toEqual([])
    expect(await tipOn(afrikaans, '2027-03-01')).toEqual([])
  })

  it('gives an Afrikaans learner an English tip, marked en, while no tip has Afrikaans text', async () => {
    await db.query(
      "insert into public.tips (text_en, status) values ('Test fixture tip A', 'approved')",
    )
    expect(await tipOn(afrikaans, '2027-03-01')).toEqual([
      { tip_id: expect.any(String), tip_text: 'Test fixture tip A', language: 'en' },
    ])
  })

  it('picks the same tip for everyone on a day, rotates through every approved tip, and skips unpublished ones', async () => {
    await db.query(`
      insert into public.tips (text_en, text_af, status, starts_on) values
        ('Test fixture tip B', 'Toets wenk B', 'approved', null),
        ('Test fixture tip C', 'Toets wenk C', 'approved', '2027-01-01'),
        ('Test fixture tip future', 'Toets toekoms', 'approved', '2099-01-01')
    `)
    const other = await createAdultLearner(db, email('tips.en.other'))
    const seen = new Set<string>()
    for (let offset = 0; offset < 6; offset += 1) {
      const date = `2027-03-0${offset + 1}`
      const tip = await tipOn(english, date)
      expect(tip).toHaveLength(1)
      expect(await tipOn(english, date)).toEqual(tip)
      expect(await tipOn(other, date)).toEqual(tip)
      seen.add(tip[0]!.tip_text)
    }
    expect([...seen].sort()).toEqual([
      'Test fixture tip A',
      'Test fixture tip B',
      'Test fixture tip C',
    ])

    const beforeC = new Set<string>()
    for (let offset = 1; offset <= 9; offset += 1) {
      const tip = await tipOn(english, `2026-12-2${offset}`)
      beforeC.add(tip[0]!.tip_text)
    }
    expect([...beforeC].sort()).toEqual(['Test fixture tip A', 'Test fixture tip B'])
  })

  it('gives Afrikaans learners only tips with Afrikaans text once there are some', async () => {
    const seen = new Set<string>()
    for (let offset = 0; offset < 6; offset += 1) {
      const tip = await tipOn(afrikaans, `2027-03-0${offset + 1}`)
      expect(tip[0]!.language).toBe('af')
      seen.add(tip[0]!.tip_text)
    }
    expect([...seen].sort()).toEqual(['Toets wenk B', 'Toets wenk C'])
  })

  it('shows a tip scheduled for a day on that day', async () => {
    await db.query(
      "insert into public.tips (text_en, text_af, status, starts_on) values ('Test fixture tip scheduled', 'Toets geskeduleer', 'approved', '2027-05-05')",
    )
    expect((await tipOn(english, '2027-05-05'))[0]!.tip_text).toBe('Test fixture tip scheduled')
    expect((await tipOn(afrikaans, '2027-05-05'))[0]!.tip_text).toBe('Toets geskeduleer')
  })

  it("uses today's South African date by default and needs a signed-in caller", async () => {
    const byDefault = await rows(english, 'select tip_id from public.tip_of_the_day()')
    const explicit = await rows(english, 'select tip_id from public.tip_of_the_day($1)', [today])
    expect(byDefault).toEqual(explicit)
    await expect(
      asAnon(db, (tx) => tx.query('select * from public.tip_of_the_day()')),
    ).rejects.toThrow(/permission denied/)
  })
})

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

describe('notifications: unread count and mark read', () => {
  let learner: string
  let other: string
  let otherNotification: string

  async function notify(userId: string, read = false): Promise<string> {
    const result = await db.query<{ id: string }>(
      `insert into public.notifications (user_id, type, title_key, read_at)
       values ($1, 'study_reminder', 'notifications.studyReminder', case when $2 then now() end)
       returning id`,
      [userId, read],
    )
    return result.rows[0]!.id
  }

  async function unread(userId: string): Promise<number> {
    const result = await rows<{ n: number }>(
      userId,
      'select public.unread_notification_count() as n',
    )
    return result[0]!.n
  }

  beforeAll(async () => {
    learner = await createAdultLearner(db, email('bell'))
    other = await createAdultLearner(db, email('bell.other'))
    await notify(learner)
    await notify(learner)
    await notify(learner)
    await notify(learner, true)
    otherNotification = await notify(other)
    await notify(other)
  })

  it("counts only the caller's unread notifications", async () => {
    expect(await unread(learner)).toBe(3)
    expect(await unread(other)).toBe(2)
  })

  it("marks one read, is fine to repeat, and refuses someone else's", async () => {
    const [first] = await rows<{ id: string }>(
      learner,
      'select id from public.notifications where read_at is null order by created_at, id limit 1',
    )
    await call(learner, 'select public.mark_notification_read($1)', [first!.id])
    expect(await unread(learner)).toBe(2)
    await call(learner, 'select public.mark_notification_read($1)', [first!.id])
    expect(await unread(learner)).toBe(2)

    await expectCode(
      call(learner, 'select public.mark_notification_read($1)', [otherNotification]),
      'not_found',
    )
    expect(await unread(other)).toBe(2)
  })

  it("marks all of the caller's notifications read and returns how many changed", async () => {
    const result = await rows<{ n: number }>(
      learner,
      'select public.mark_all_notifications_read() as n',
    )
    expect(result).toEqual([{ n: 2 }])
    expect(await unread(learner)).toBe(0)
    expect(await unread(other)).toBe(2)
    expect(await rows(learner, 'select public.mark_all_notifications_read() as n')).toEqual([
      { n: 0 },
    ])
  })

  it('lets a client change read_at only', async () => {
    await expect(
      call(learner, "update public.notifications set title_key = 'x' where user_id = $1", [
        learner,
      ]),
    ).rejects.toThrow(/permission denied/)
    await expect(
      call(
        learner,
        "insert into public.notifications (user_id, type, title_key) values ($1, 'x', 'x')",
        [learner],
      ),
    ).rejects.toThrow(/permission denied/)
  })
})

// ---------------------------------------------------------------------------
// Dashboard summary and exam countdown
// ---------------------------------------------------------------------------

interface Summary {
  today: string
  next_exam_kind: string | null
  next_exam_on: string | null
  days_to_next_exam: number | null
  final_exam_on: string | null
  days_to_final_exam: number | null
  current_streak: number
  longest_streak: number
  last_active_on: string | null
  week_activity: boolean[]
  tasks_today: number
  tasks_done_today: number
  unread_notifications: number
}

async function summaryOf(learner: string): Promise<Summary> {
  const result = await rows<Summary>(
    learner,
    `select today::text, next_exam_kind, next_exam_on::text, days_to_next_exam,
       final_exam_on::text, days_to_final_exam, current_streak, longest_streak,
       last_active_on::text, week_activity, tasks_today, tasks_done_today, unread_notifications
     from public.my_dashboard_summary()`,
  )
  expect(result).toHaveLength(1)
  return result[0]!
}

async function setExamDates(learner: string, trial: string | null, final: string | null) {
  await db.query('delete from public.learner_exam_dates where learner_id = $1', [learner])
  if (trial) {
    await db.query(
      "insert into public.learner_exam_dates (learner_id, kind, starts_on) values ($1, 'trial', $2)",
      [learner, trial],
    )
  }
  if (final) {
    await db.query(
      "insert into public.learner_exam_dates (learner_id, kind, starts_on) values ($1, 'final', $2)",
      [learner, final],
    )
  }
}

describe('my_dashboard_summary()', () => {
  it('returns one row with nulls and zeros for a new learner with no exam date set', async () => {
    const learner = await createAdultLearner(db, email('summary.empty'))
    expect(await summaryOf(learner)).toEqual({
      today,
      next_exam_kind: null,
      next_exam_on: null,
      days_to_next_exam: null,
      final_exam_on: null,
      days_to_final_exam: null,
      current_streak: 0,
      longest_streak: 0,
      last_active_on: null,
      week_activity: [false, false, false, false, false, false, false],
      tasks_today: 0,
      tasks_done_today: 0,
      unread_notifications: 0,
    })
  })

  it('counts down to the trial first, with the final on the second line', async () => {
    const learner = await createAdultLearner(db, email('summary.trial'))
    await setExamDates(learner, day(42), day(105))
    expect(await summaryOf(learner)).toEqual(
      expect.objectContaining({
        next_exam_kind: 'trial',
        next_exam_on: day(42),
        days_to_next_exam: 42,
        final_exam_on: day(105),
        days_to_final_exam: 105,
      }),
    )
  })

  it('moves to the final once the trial has passed, counts the exam day as 0, and is null when all are past', async () => {
    const learner = await createAdultLearner(db, email('summary.final'))
    await setExamDates(learner, day(-5), day(30))
    expect(await summaryOf(learner)).toEqual(
      expect.objectContaining({
        next_exam_kind: 'final',
        days_to_next_exam: 30,
        days_to_final_exam: 30,
      }),
    )
    await setExamDates(learner, day(-30), day(0))
    expect(await summaryOf(learner)).toEqual(
      expect.objectContaining({ next_exam_kind: 'final', days_to_next_exam: 0 }),
    )
    await setExamDates(learner, day(-60), day(-1))
    expect(await summaryOf(learner)).toEqual(
      expect.objectContaining({
        next_exam_kind: null,
        next_exam_on: null,
        days_to_next_exam: null,
        final_exam_on: null,
        days_to_final_exam: null,
      }),
    )
  })

  it('uses only a trial when no final is set', async () => {
    const learner = await createAdultLearner(db, email('summary.trial.only'))
    await setExamDates(learner, day(10), null)
    expect(await summaryOf(learner)).toEqual(
      expect.objectContaining({
        next_exam_kind: 'trial',
        days_to_next_exam: 10,
        final_exam_on: null,
        days_to_final_exam: null,
      }),
    )
  })

  it("fills this week's dots, today's progress, the streak and the bell from real data", async () => {
    const learner = await createAdultLearner(db, email('summary.week'))
    await pastActivity(learner, [-1, -14])
    const id = await addTask(learner)
    await addTask(learner)
    await addTask(learner, { due_on: day(1) })
    await tick(learner, id)
    await db.query(
      "insert into public.notifications (user_id, type, title_key) values ($1, 'achievement', 'notifications.achievement')",
      [learner],
    )

    const summary = await summaryOf(learner)
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
    const expected = [false, false, false, false, false, false, false]
    expected[weekday] = true
    if (weekday > 0) expected[weekday - 1] = true
    expect(summary).toEqual(
      expect.objectContaining({
        current_streak: 2,
        longest_streak: 2,
        last_active_on: today,
        week_activity: expected,
        tasks_today: 2,
        tasks_done_today: 1,
        unread_notifications: 1,
      }),
    )
  })

  it('shows 0 for a streak whose last active day was before yesterday', async () => {
    const learner = await createAdultLearner(db, email('summary.stale'))
    await db.query(
      `insert into public.streaks (learner_id, current_length, longest_length, last_active_on)
       values ($1, 9, 12, $2)`,
      [learner, day(-2)],
    )
    expect(await summaryOf(learner)).toEqual(
      expect.objectContaining({ current_streak: 0, longest_streak: 12, last_active_on: day(-2) }),
    )
  })
})

// ---------------------------------------------------------------------------
// Isolation: one learner never reaches another's tasks, streak or notifications
// ---------------------------------------------------------------------------

describe('learner isolation for tasks, streaks and notifications', () => {
  let learnerA: string
  let learnerB: string
  let taskB: string
  let notificationB: string

  beforeAll(async () => {
    learnerA = await createAdultLearner(db, email('iso.a'))
    learnerB = await createAdultLearner(db, email('iso.b'))
    await tick(learnerA, await addTask(learnerA, { title: 'A task' }))
    taskB = await addTask(learnerB, { title: 'B task' })
    await addTask(learnerB, { title: 'B task two' })
    await pastActivity(learnerB, [-2, -1])
    await tick(learnerB, taskB)
    const result = await db.query<{ id: string }>(
      `insert into public.notifications (user_id, type, title_key)
       values ($1, 'study_reminder', 'notifications.studyReminder') returning id`,
      [learnerB],
    )
    notificationB = result.rows[0]!.id
  })

  it("does not let learner A read learner B's tasks, activity, streak or notifications", async () => {
    for (const [table, owner] of [
      ['study_tasks', 'learner_id'],
      ['study_activity', 'learner_id'],
      ['streaks', 'learner_id'],
      ['notifications', 'user_id'],
    ] as const) {
      const visible = await rows<{ n: number }>(
        learnerA,
        `select count(*)::int as n from public.${table} where ${owner} = $1`,
        [learnerB],
      )
      expect(visible, table).toEqual([{ n: 0 }])
    }
    expect(await rows(learnerA, 'select title from public.study_tasks')).toEqual([
      { title: 'A task' },
    ])
  })

  it("does not let learner A edit, delete, tick or untick learner B's tasks", async () => {
    await asUser(db, learnerA, async (tx) => {
      const updated = await tx.query(
        "update public.study_tasks set title = 'Hijacked' where id = $1",
        [taskB],
      )
      expect(updated.affectedRows).toBe(0)
      const deleted = await tx.query('delete from public.study_tasks where learner_id = $1', [
        learnerB,
      ])
      expect(deleted.affectedRows).toBe(0)
    })
    await expectCode(tick(learnerA, taskB, false), 'not_found')
    await expectCode(tick(learnerA, taskB), 'not_found')
    await expect(
      call(
        learnerA,
        "insert into public.study_tasks (learner_id, title, due_on) values ($1, 'Planted', $2)",
        [learnerB, today],
      ),
    ).rejects.toThrow(/row-level security/)

    const tasks = await db.query(
      'select title, completed_at is not null as done from public.study_tasks where learner_id = $1 order by title',
      [learnerB],
    )
    expect(tasks.rows).toEqual([
      { title: 'B task', done: true },
      { title: 'B task two', done: false },
    ])
    expect((await summaryOf(learnerB)).current_streak).toBe(3)
  })

  it("does not let learner A mark learner B's notifications read", async () => {
    await expectCode(
      call(learnerA, 'select public.mark_notification_read($1)', [notificationB]),
      'not_found',
    )
    await call(learnerA, 'select public.mark_all_notifications_read()')
    await asUser(db, learnerA, async (tx) => {
      const updated = await tx.query(
        'update public.notifications set read_at = now() where user_id = $1',
        [learnerB],
      )
      expect(updated.affectedRows).toBe(0)
    })
    expect((await summaryOf(learnerB)).unread_notifications).toBe(1)
  })

  it("counts only the caller's own data in the dashboard summary", async () => {
    expect(await summaryOf(learnerA)).toEqual(
      expect.objectContaining({ current_streak: 1, tasks_today: 1, unread_notifications: 0 }),
    )
    expect(await summaryOf(learnerB)).toEqual(
      expect.objectContaining({ current_streak: 3, tasks_today: 2, tasks_done_today: 1 }),
    )
  })

  it('does not give a parent a learner summary without an active link', async () => {
    const parent = await createParent(db, email('iso.parent'))
    await expectCode(
      call(parent, 'select * from public.parent_learner_summary($1)', [learnerB]),
      'not_allowed',
    )
  })
})
