// @vitest-environment node
// Sprint 6 database rules: the consent status function, the knowledge base (only approved chunks
// of approved content can be retrieved), the Tutor's daily limit and the reply rules
// (docs/api-contract.md, "AI Tutor (Sprint 6)").
//
// Every content row and chunk below is a labelled TEST FIXTURE written for these tests. None of it
// is WS12 or book content.
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  asAnon,
  asService,
  asUser,
  createAdultLearner,
  createMinorLearner,
  createParent,
  createTestDatabase,
  type Tx,
} from './harness.ts'
import { CONSENT_POLICY_VERSION, contactHash } from '../functions/_shared/contact.ts'

let db: PGlite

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
})

afterAll(async () => {
  await db.close()
})

let emailCounter = 0
function email(label: string): string {
  emailCounter += 1
  return `${label}.${emailCounter}@example.test`
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toThrow(new RegExp(`^${code}$`))
}

let slugCounter = 0
async function fixtureContent(
  options: { status?: string; version?: number; minTier?: string } = {},
): Promise<string> {
  slugCounter += 1
  const result = await db.query<{ id: string }>(
    `insert into public.content (kind, slug, title_en, status, version)
     values ('explanation', $1, 'TEST FIXTURE', $2, $3) returning id`,
    [`test-fixture-${slugCounter}`, options.status ?? 'approved', options.version ?? 1],
  )
  const id = result.rows[0]!.id
  if (options.minTier) {
    await db.query(
      `insert into public.lessons (content_id, mls_number, week_number, min_tier)
       values ($1, $2, $2, $3)`,
      [id, 40 + slugCounter, options.minTier],
    )
  }
  return id
}

async function fixtureChunk(
  contentId: string,
  text: string,
  options: { language?: string; status?: string; version?: number; label?: string } = {},
): Promise<string> {
  const result = await asService(db, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.kb_chunks
         (content_id, content_version, language, text, status, source_label, position)
       values ($1, $2, $3, $4, $5, $6,
         (select coalesce(max(position), 0) + 1 from public.kb_chunks where content_id = $1))
       returning id`,
      [
        contentId,
        options.version ?? 1,
        options.language ?? 'en',
        text,
        options.status ?? 'approved',
        options.label ?? 'TEST 1',
      ],
    ),
  )
  return result.rows[0]!.id
}

interface Retrieved {
  available: number
  chunks: { id: string; content_id: string; source_label: string; text: string }[]
}

function retrieve(userId: string, question: string, language = 'en'): Promise<Retrieved> {
  return asUser(db, userId, async (tx) => {
    const result = await tx.query<{ r: Retrieved }>(
      'select public.retrieve_tutor_content($1, $2) as r',
      [question, language],
    )
    return result.rows[0]!.r
  })
}

interface Turn {
  conversation_id: string
  question_id: string
  used_today: number
  daily_limit: number
  grade: number | null
}

function beginTurn(tx: Tx, question: string, conversationId: string | null = null) {
  return tx
    .query<{ t: Turn }>('select public.tutor_begin_turn($1, $2) as t', [conversationId, question])
    .then((result) => result.rows[0]!.t)
}

async function clearKnowledgeBase() {
  await db.exec('delete from public.kb_chunks; delete from public.lessons where mls_number > 40;')
}

describe('my_consent_status() replaces the view', () => {
  it('is a function and the view is gone', async () => {
    const view = await db.query(
      `select 1 from pg_views where schemaname = 'public' and viewname = 'my_consent_status'`,
    )
    expect(view.rows).toEqual([])
  })

  it('shows a learner only their own consent requests, without the parent contact', async () => {
    const learner = await createMinorLearner(db, email('minor'))
    const other = await createMinorLearner(db, email('minor'))
    const hashA = await contactHash(email('parent'))
    const hashB = await contactHash(email('parent'))
    await asUser(db, learner, (tx) =>
      tx.query('select public.request_consent($1, $2)', [hashA, CONSENT_POLICY_VERSION]),
    )
    await asUser(db, other, (tx) =>
      tx.query('select public.request_consent($1, $2)', [hashB, CONSENT_POLICY_VERSION]),
    )

    const rows = await asUser(db, learner, (tx) =>
      tx.query<Record<string, unknown>>('select * from public.my_consent_status()'),
    )
    expect(rows.rows).toHaveLength(1)
    expect(Object.keys(rows.rows[0]!).sort()).toEqual(['given_at', 'id', 'status', 'withdrawn_at'])
    expect(rows.rows[0]!.status).toBe('pending')
  })

  it('cannot be called signed out', async () => {
    await expect(
      asAnon(db, (tx) => tx.query('select * from public.my_consent_status()')),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('knowledge base chunks', () => {
  it('stay server only: learners cannot read or write them', async () => {
    const learner = await createAdultLearner(db, email('adult'))
    await expect(
      asUser(db, learner, (tx) => tx.query('select id from public.kb_chunks')),
    ).rejects.toThrow(/permission denied/)
    const contentId = await fixtureContent()
    await expect(
      asUser(db, learner, (tx) =>
        tx.query(
          `insert into public.kb_chunks (content_id, content_version, language, text)
           values ($1, 1, 'en', 'TEST FIXTURE')`,
          [contentId],
        ),
      ),
    ).rejects.toThrow(/permission denied/)
  })

  it('can only be approved from approved content at its current version, with a label', async () => {
    const draft = await fixtureContent({ status: 'draft' })
    await expect(fixtureChunk(draft, 'TEST FIXTURE draft')).rejects.toThrow(/invalid_input/)

    const approved = await fixtureContent({ version: 2 })
    await expect(fixtureChunk(approved, 'TEST FIXTURE old', { version: 1 })).rejects.toThrow(
      /invalid_input/,
    )
    await expect(
      asService(db, (tx) =>
        tx.query(
          `insert into public.kb_chunks (content_id, content_version, language, text, status)
           values ($1, 2, 'en', 'TEST FIXTURE unlabelled', 'approved')`,
          [approved],
        ),
      ),
    ).rejects.toThrow(/invalid_input/)

    const id = await fixtureChunk(approved, 'TEST FIXTURE current', { version: 2 })
    const row = await db.query<{ approved_at: string | null }>(
      'select approved_at from public.kb_chunks where id = $1',
      [id],
    )
    expect(row.rows[0]!.approved_at).not.toBeNull()
    await clearKnowledgeBase()
  })
  it('go back to draft when the text of an approved chunk changes', async () => {
    const contentId = await fixtureContent()
    const id = await fixtureChunk(contentId, 'TEST FIXTURE approved text')
    await asService(db, (tx) =>
      tx.query("update public.kb_chunks set text = 'TEST FIXTURE edited text' where id = $1", [id]),
    )
    const edited = await db.query<{ status: string; approved_at: string | null }>(
      'select status, approved_at from public.kb_chunks where id = $1',
      [id],
    )
    expect(edited.rows).toEqual([{ status: 'draft', approved_at: null }])

    await asService(db, (tx) =>
      tx.query("update public.kb_chunks set status = 'approved' where id = $1", [id]),
    )
    await asService(db, (tx) =>
      tx.query("update public.kb_chunks set source_label = 'TEST 9' where id = $1", [id]),
    )
    const relabelled = await db.query<{ status: string }>(
      'select status from public.kb_chunks where id = $1',
      [id],
    )
    expect(relabelled.rows).toEqual([{ status: 'approved' }])
    await clearKnowledgeBase()
  })
})

describe('retrieve_tutor_content()', () => {
  let learner: string
  let gravity: string

  beforeAll(async () => {
    learner = await createAdultLearner(db, email('adult'))
    const content = await fixtureContent()
    gravity = await fixtureChunk(
      content,
      'TEST FIXTURE: a pendulum swings because gravity pulls the weight back to the middle.',
      { label: 'TEST 1' },
    )
    await fixtureChunk(
      content,
      'TEST FIXTURE: a kettle whistles when the water inside reaches boiling point.',
      { label: 'TEST 2' },
    )
  })

  afterAll(clearKnowledgeBase)

  it('returns the relevant approved chunk with its source label', async () => {
    const result = await retrieve(learner, 'Why does a pendulum swing back?')
    expect(result.available).toBe(2)
    expect(result.chunks.map((chunk) => chunk.id)).toEqual([gravity])
    expect(result.chunks[0]!.source_label).toBe('TEST 1')
  })

  it('returns nothing for a question the content does not cover', async () => {
    const result = await retrieve(learner, 'What is the capital city of Peru?')
    expect(result).toEqual({ available: 2, chunks: [] })
  })

  it('needs at least half of the question words, so one shared word is not enough', async () => {
    const result = await retrieve(learner, 'How do volcanoes, glaciers and pendulums form?')
    expect(result.chunks).toEqual([])
  })

  it('ignores filler words such as "explain" and "help me study"', async () => {
    const result = await retrieve(learner, 'Please explain and help me study this lesson')
    expect(result.chunks).toEqual([])
  })

  it('never returns draft or retired chunks, or chunks of content that is no longer approved', async () => {
    const draftChunkContent = await fixtureContent()
    await fixtureChunk(draftChunkContent, 'TEST FIXTURE: glaciers carve valleys slowly.', {
      status: 'draft',
    })
    const retiredContent = await fixtureContent()
    await fixtureChunk(retiredContent, 'TEST FIXTURE: glaciers melt in summer.')
    await db.query("update public.content set status = 'retired' where id = $1", [retiredContent])
    const revisedContent = await fixtureContent()
    await fixtureChunk(revisedContent, 'TEST FIXTURE: glaciers move downhill.')
    await db.query('update public.content set version = 2 where id = $1', [revisedContent])

    const result = await retrieve(learner, 'glaciers')
    expect(result).toEqual({ available: 2, chunks: [] })
  })

  it('answers only in the asked language, with Afrikaans filler words ignored', async () => {
    const content = await fixtureContent()
    const af = await fixtureChunk(
      content,
      "TOETS: 'n slinger swaai omdat swaartekrag dit terugtrek.",
      {
        language: 'af',
        label: 'TOETS 1',
      },
    )
    const english = await retrieve(learner, 'slinger swaartekrag')
    expect(english.chunks).toEqual([])
    const result = await retrieve(learner, 'Verduidelik asseblief hoekom die slinger swaai', 'af')
    expect(result.available).toBe(1)
    expect(result.chunks.map((chunk) => chunk.id)).toEqual([af])
    expect((await retrieve(learner, 'Wat is die les?', 'af')).chunks).toEqual([])
  })

  it('respects the tier of the lesson a chunk belongs to', async () => {
    const paid = await fixtureContent({ minTier: 'r349' })
    await fixtureChunk(paid, 'TEST FIXTURE: comets have icy tails.')
    expect((await retrieve(learner, 'comets icy tails')).chunks).toEqual([])
  })

  it('reports nothing available when the knowledge base is empty', async () => {
    const fresh = await createAdultLearner(db, email('adult'))
    await clearKnowledgeBase()
    expect(await retrieve(fresh, 'Why does a pendulum swing?')).toEqual({
      available: 0,
      chunks: [],
    })
  })

  it('needs a signed-in learner with consent and a valid question', async () => {
    await expect(
      asAnon(db, (tx) => tx.query("select public.retrieve_tutor_content('x', 'en')")),
    ).rejects.toThrow(/permission denied/)
    const minor = await createMinorLearner(db, email('minor'))
    await expect(retrieve(minor, 'pendulum')).rejects.toThrow(/consent_required/)
    await expect(retrieve(learner, ' ')).rejects.toThrow(/invalid_input/)
    await expect(retrieve(learner, 'pendulum', 'fr')).rejects.toThrow(/invalid_input/)
    await expect(retrieve(learner, 'a'.repeat(1001))).rejects.toThrow(/invalid_input/)
  })
})

describe('Tutor turns and the daily limit', () => {
  it('saves the question in a new conversation and returns only the grade', async () => {
    const learner = await createAdultLearner(db, email('adult'))
    await db.query('update public.profiles set grade = 12 where id = $1', [learner])
    const turn = await asUser(db, learner, (tx) => beginTurn(tx, '  What is a pendulum?  '))
    expect(Object.keys(turn).sort()).toEqual([
      'conversation_id',
      'daily_limit',
      'grade',
      'question_id',
      'used_today',
    ])
    expect(turn.grade).toBe(12)
    expect(turn.used_today).toBe(1)
    expect(turn.daily_limit).toBe(20)
    const saved = await asUser(db, learner, (tx) =>
      tx.query<{ text: string; role: string }>('select text, role from public.ai_messages'),
    )
    expect(saved.rows).toEqual([{ text: 'What is a pendulum?', role: 'learner' }])

    const next = await asUser(db, learner, (tx) =>
      beginTurn(tx, 'And a kettle?', turn.conversation_id),
    )
    expect(next.conversation_id).toBe(turn.conversation_id)
    expect(next.used_today).toBe(2)
  })

  it('refuses another learner conversation, a blank question and a minor without consent', async () => {
    const owner = await createAdultLearner(db, email('adult'))
    const other = await createAdultLearner(db, email('adult'))
    const turn = await asUser(db, owner, (tx) => beginTurn(tx, 'Question'))
    await expectCode(
      asUser(db, other, (tx) => beginTurn(tx, 'Mine now', turn.conversation_id)),
      'not_found',
    )
    await expectCode(
      asUser(db, owner, (tx) => beginTurn(tx, '   ')),
      'invalid_input',
    )
    const minor = await createMinorLearner(db, email('minor'))
    await expectCode(
      asUser(db, minor, (tx) => beginTurn(tx, 'Question')),
      'consent_required',
    )
  })

  it('stops at the daily limit from the settings table and starts again the next SA day', async () => {
    const learner = await createAdultLearner(db, email('adult'))
    await db.query(
      "update public.ai_agent_settings set daily_message_limit = 2 where agent = 'tutor'",
    )
    const at = <T>(now: string, work: (tx: Tx) => Promise<T>) =>
      asUser(db, learner, async (tx) => {
        await tx.query("select set_config('ws12.test_now', $1, true)", [now])
        return work(tx)
      })
    try {
      await db.query(
        `insert into public.ai_conversations (id, learner_id)
         values ('00000000-0000-4000-8000-000000000601', $1)`,
        [learner],
      )
      // Two questions late on 2027-03-10 in South Africa (21:30 and 23:30 UTC+2).
      await db.query(
        `insert into public.ai_messages (conversation_id, role, text, created_at) values
           ('00000000-0000-4000-8000-000000000601', 'learner', 'one', '2027-03-10T19:30:00Z'),
           ('00000000-0000-4000-8000-000000000601', 'learner', 'two', '2027-03-10T21:30:00Z')`,
      )
      await expectCode(
        at('2027-03-10T21:45:00Z', (tx) => beginTurn(tx, 'three')),
        'rate_limited',
      )
      const status = await at('2027-03-10T21:45:00Z', (tx) =>
        tx.query<{ s: unknown }>("select public.tutor_status('en') as s"),
      )
      expect(status.rows[0]!.s).toEqual({ has_content: false, daily_limit: 2, used_today: 2 })
      // 22:30 UTC is 00:30 on 2027-03-11 in South Africa: a new day.
      const turn = await at('2027-03-10T22:30:00Z', (tx) => beginTurn(tx, 'four', null))
      expect(turn.used_today).toBe(1)
    } finally {
      await db.query(
        "update public.ai_agent_settings set daily_message_limit = 20 where agent = 'tutor'",
      )
    }
  })

  it('keeps the settings table away from clients', async () => {
    const learner = await createAdultLearner(db, email('adult'))
    await expect(
      asUser(db, learner, (tx) =>
        tx.query('update public.ai_agent_settings set daily_message_limit = 500'),
      ),
    ).rejects.toThrow(/permission denied/)
  })

  it('reports whether approved content exists in the language', async () => {
    const learner = await createAdultLearner(db, email('adult'))
    const content = await fixtureContent()
    await fixtureChunk(content, 'TEST FIXTURE: kites fly on wind.')
    const status = await asUser(db, learner, (tx) =>
      tx.query<{ en: { has_content: boolean }; af: { has_content: boolean } }>(
        "select public.tutor_status('en') as en, public.tutor_status('af') as af",
      ),
    )
    expect(status.rows[0]!.en.has_content).toBe(true)
    expect(status.rows[0]!.af.has_content).toBe(false)
    await clearKnowledgeBase()
    const parent = await createParent(db, email('parent'))
    await expect(
      asUser(db, parent, (tx) => tx.query("select public.tutor_status('xx')")),
    ).rejects.toThrow(/invalid_input/)
  })
})

describe('tutor_record_reply()', () => {
  let learner: string
  let chunk: string
  let draftChunk: string

  beforeAll(async () => {
    learner = await createAdultLearner(db, email('adult'))
    const content = await fixtureContent()
    chunk = await fixtureChunk(content, 'TEST FIXTURE: boats float on water.')
    draftChunk = await fixtureChunk(content, 'TEST FIXTURE: draft text.', { status: 'draft' })
  })

  afterAll(clearKnowledgeBase)

  function record(questionId: string, kind: string, text: string | null, sources: string[]) {
    return asService(db, (tx) =>
      tx.query<{ id: string }>('select public.tutor_record_reply($1, $2, $3, $4) as id', [
        questionId,
        kind,
        text,
        sources,
      ]),
    )
  }

  it('cannot be called by a learner', async () => {
    const turn = await asUser(db, learner, (tx) => beginTurn(tx, 'Boats?'))
    await expect(
      asUser(db, learner, (tx) =>
        tx.query("select public.tutor_record_reply($1, 'no_content', null, '{}')", [
          turn.question_id,
        ]),
      ),
    ).rejects.toThrow(/permission denied/)
  })

  it('saves an answer only with approved sources', async () => {
    const turn = await asUser(db, learner, (tx) => beginTurn(tx, 'Why do boats float?'))
    await expectCode(record(turn.question_id, 'answer', 'Boats float.', []), 'invalid_input')
    await expectCode(
      record(turn.question_id, 'answer', 'Boats float.', [draftChunk]),
      'invalid_input',
    )
    await expectCode(record(turn.question_id, 'answer', '  ', [chunk]), 'invalid_input')
    await record(turn.question_id, 'answer', ' Boats float on water. ', [chunk])

    const saved = await asUser(db, learner, (tx) =>
      tx.query<{ text: string; reply_kind: string; source_chunk_ids: string[] }>(
        `select text, reply_kind, source_chunk_ids from public.ai_messages
         where role = 'assistant' and conversation_id = $1`,
        [turn.conversation_id],
      ),
    )
    expect(saved.rows).toEqual([
      { text: 'Boats float on water.', reply_kind: 'answer', source_chunk_ids: [chunk] },
    ])
  })

  it('saves fixed replies without model text or sources, and flags a support reply', async () => {
    const turn = await asUser(db, learner, (tx) => beginTurn(tx, 'Something heavy'))
    await expectCode(record(turn.question_id, 'no_content', null, [chunk]), 'invalid_input')
    await expectCode(record(turn.question_id, 'made_up', null, []), 'invalid_input')
    await record(turn.question_id, 'support', 'ignored model text', [])

    const rows = await db.query<{ role: string; text: string; flagged: boolean }>(
      `select role, text, flagged from public.ai_messages
       where conversation_id = $1 order by created_at, role desc`,
      [turn.conversation_id],
    )
    expect(rows.rows).toEqual([
      { role: 'learner', text: 'Something heavy', flagged: true },
      { role: 'assistant', text: 'support', flagged: false },
    ])
  })

  it('answers not_found for an unknown question', async () => {
    await expectCode(
      record('00000000-0000-4000-8000-000000000699', 'no_content', null, []),
      'not_found',
    )
  })
})
