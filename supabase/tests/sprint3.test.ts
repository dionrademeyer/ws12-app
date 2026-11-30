// @vitest-environment node
// Sprint 3 database rules: exam date order, study tasks, streaks, Tip of the Day,
// notifications and the dashboard summary (docs/api-contract.md).
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { asUser, createAdultLearner, createTestDatabase, type Tx } from './harness.ts'

let db: PGlite

beforeAll(async () => {
  db = await createTestDatabase({ seed: true })
})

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
