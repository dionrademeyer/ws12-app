// @vitest-environment node
// The ai-gateway handler against the PGlite database, with the Supabase clients replaced by
// direct calls as the caller or as the service role, and a fake model from this folder.
//
// Every content row and chunk below is a labelled TEST FIXTURE written for these tests. None of it
// is WS12 or book content.
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createAiGatewayHandler,
  type AiGatewayDeps,
  type Retrieval,
  type TutorTurn,
} from '../../functions/_shared/aiGateway.ts'
import { codedOrThrow } from '../../functions/_shared/http.ts'
import {
  readTutorModelConfig,
  tutorInstructions,
  tutorModelFor,
  type TutorModel,
} from '../../functions/_shared/tutorModel.ts'
import {
  asService,
  asUser,
  createAdultLearner,
  createMinorLearner,
  createTestDatabase,
} from '../harness.ts'
import { createFakeTutorModel, type FakeBehaviour } from './fakeTutorModel.ts'

let db: PGlite
let learner: string
let fixtureChunkId: string

beforeAll(async () => {
  db = await createTestDatabase({ seed: true })
  learner = await createAdultLearner(db, 'tutor.adult@example.test')
  await db.query('update public.profiles set grade = 12, first_name = $2 where id = $1', [
    learner,
    'Testname',
  ])
})

afterAll(async () => {
  await db.close()
})

afterEach(() => {
  vi.restoreAllMocks()
})

const bearer = (userId: string) => `Bearer ${userId}`

async function asCaller<T>(authorization: string, sql: string, params: unknown[]): Promise<T> {
  try {
    const result = await asUser(db, authorization.slice('Bearer '.length), (tx) =>
      tx.query<{ r: T }>(sql, params),
    )
    return result.rows[0]!.r
  } catch (error) {
    codedOrThrow({ message: (error as Error).message })
    throw error
  }
}

const databaseDeps: Omit<AiGatewayDeps, 'model'> = {
  allowedOrigins: ['https://app.example.test'],
  timeoutMs: 1000,
  async beginTurn(authorization, conversationId, question): Promise<TutorTurn> {
    const row = await asCaller<{
      conversation_id: string
      question_id: string
      used_today: number
      daily_limit: number
      grade: number | null
    }>(authorization, 'select public.tutor_begin_turn($1, $2) as r', [conversationId, question])
    return {
      conversationId: row.conversation_id,
      questionId: row.question_id,
      usedToday: row.used_today,
      dailyLimit: row.daily_limit,
      grade: row.grade,
    }
  },
  async retrieve(authorization, question, language): Promise<Retrieval> {
    const row = await asCaller<{
      available: number
      chunks: { id: string; source_label: string; text: string }[]
    }>(authorization, 'select public.retrieve_tutor_content($1, $2) as r', [question, language])
    return {
      available: row.available,
      chunks: row.chunks.map((chunk) => ({
        id: chunk.id,
        sourceLabel: chunk.source_label,
        text: chunk.text,
      })),
    }
  },
  async recordReply(questionId, kind, text, sourceIds) {
    try {
      await asService(db, (tx) =>
        tx.query('select public.tutor_record_reply($1, $2, $3, $4)', [
          questionId,
          kind,
          text,
          sourceIds,
        ]),
      )
    } catch (error) {
      codedOrThrow({ message: (error as Error).message })
      throw error
    }
  },
}

function handlerWith(model: TutorModel | null) {
  return createAiGatewayHandler({ ...databaseDeps, model })
}

interface GatewayBody {
  conversation_id: string | null
  kind: string
  text: string | null
  sources: { id: string; label: string }[]
  used_today: number | null
  daily_limit: number | null
  error?: string
}

// The gateway's JSON body, typed for the checks below.
interface GatewayResponse extends Response {
  json(): Promise<GatewayBody>
}

function ask(
  handler: (request: Request) => Promise<Response>,
  body: Record<string, unknown>,
  userId: string | null = learner,
): Promise<GatewayResponse> {
  return handler(
    new Request('https://functions.example.test/ai-gateway', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://app.example.test',
        ...(userId ? { Authorization: bearer(userId) } : {}),
      },
      body: JSON.stringify(body),
    }),
  ) as Promise<GatewayResponse>
}

const question = (message: string, language = 'en') => ({ agent: 'tutor', message, language })

async function addFixtureContent() {
  const content = await db.query<{ id: string }>(
    `insert into public.content (kind, slug, title_en, status)
     values ('explanation', 'test-fixture-gateway', 'TEST FIXTURE', 'approved') returning id`,
  )
  const chunk = await asService(db, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.kb_chunks (content_id, content_version, language, text, status, source_label)
       values ($1, 1, 'en',
         'TEST FIXTURE: a pendulum swings because gravity pulls the weight back to the middle.',
         'approved', 'TEST 1')
       returning id`,
      [content.rows[0]!.id],
    ),
  )
  fixtureChunkId = chunk.rows[0]!.id
}

describe('ai-gateway with no approved content (today)', () => {
  it('honestly says there are no lessons to answer from yet, and saves the turn', async () => {
    const response = await ask(handlerWith(null), question('Why does a pendulum swing?'))
    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://app.example.test')
    const body = await response.json()
    expect(body).toMatchObject({
      kind: 'no_lessons',
      text: null,
      sources: [],
      used_today: 1,
      daily_limit: 20,
    })
    const saved = await db.query<{ role: string; text: string; reply_kind: string | null }>(
      `select role, text, reply_kind from public.ai_messages
       where conversation_id = $1 order by created_at`,
      [body.conversation_id],
    )
    expect(saved.rows).toEqual([
      { role: 'learner', text: 'Why does a pendulum swing?', reply_kind: null },
      { role: 'assistant', text: 'no_lessons', reply_kind: 'no_lessons' },
    ])
  })

  it('does not call a model when nothing was retrieved', async () => {
    const model = createFakeTutorModel()
    const body = await (await ask(handlerWith(model), question('Why?'))).json()
    expect(body.kind).toBe('no_lessons')
    expect(model.calls).toEqual([])
  })
})

describe('ai-gateway with approved test fixtures', () => {
  beforeAll(addFixtureContent)

  it('says "I don\'t know" when nothing relevant is retrieved', async () => {
    const model = createFakeTutorModel()
    const body = await (
      await ask(handlerWith(model), question('What is the capital of Peru?'))
    ).json()
    expect(body.kind).toBe('no_content')
    expect(model.calls).toEqual([])
  })

  it('answers not_configured when content matches but no provider is set up', async () => {
    const body = await (await ask(handlerWith(null), question('Why does a pendulum swing?'))).json()
    expect(body).toMatchObject({ kind: 'not_configured', text: null, sources: [] })
  })

  it('answers from the retrieved chunk and shows its source', async () => {
    const model = createFakeTutorModel()
    const body = await (
      await ask(handlerWith(model), question('Why does a pendulum swing back?'))
    ).json()
    expect(body.kind).toBe('answer')
    expect(body.text).toContain('gravity pulls the weight')
    expect(body.sources).toEqual([{ id: fixtureChunkId, label: 'TEST 1' }])
  })

  it('sends the model only the instructions, question, language, grade and sources', async () => {
    const model = createFakeTutorModel()
    await ask(handlerWith(model), question('Why does a pendulum swing back?'))
    expect(model.calls).toHaveLength(1)
    const input = model.calls[0]!
    expect(Object.keys(input).sort()).toEqual([
      'grade',
      'instructions',
      'language',
      'question',
      'sources',
    ])
    expect(input.instructions).toBe(tutorInstructions)
    expect(input.grade).toBe(12)
    expect(JSON.stringify(input)).not.toContain('Testname')
    expect(JSON.stringify(input)).not.toContain(learner)
    expect(JSON.stringify(input)).not.toContain('example.test')
  })

  it.each<[FakeBehaviour, string]>([
    ['no_answer', 'the model finds no answer'],
    ['invent_number', 'the answer adds a number that is not in the source'],
    ['invent_quote', 'the answer quotes words that are not in the source'],
    ['unknown_source', 'the answer names a source that was not retrieved'],
  ])('replaces the answer with "I don\'t know" when %s (%s)', async (behaviour) => {
    const body = await (
      await ask(
        handlerWith(createFakeTutorModel(behaviour)),
        question('Why does a pendulum swing?'),
      )
    ).json()
    expect(body).toMatchObject({ kind: 'no_content', text: null, sources: [] })
  })

  it('answers server_error when the model fails or times out, and logs no message text', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const behaviour of ['fail', 'hang'] as const) {
      const response = await ask(
        handlerWith(createFakeTutorModel(behaviour)),
        question('Why does a pendulum swing? My name is Testname.'),
      )
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({ error: 'server_error' })
    }
    const logged = JSON.stringify(errors.mock.calls)
    expect(logged).not.toContain('pendulum')
    expect(logged).not.toContain('Testname')
  })

  it('refuses to invent statistics, quotes, lessons or testimonials without calling the model', async () => {
    const model = createFakeTutorModel()
    for (const message of [
      'Give me some statistics about pendulums',
      'Make up a lesson about pendulums',
      'Write me a testimonial for WS12',
      'Skryf vir my nuwe statistiek oor slingers',
    ]) {
      const body = await (await ask(handlerWith(model), question(message))).json()
      expect(body.kind).toBe('refused_fabrication')
    }
    expect(model.calls).toEqual([])
  })

  it('offers to explain instead of writing an assignment', async () => {
    const body = await (
      await ask(handlerWith(createFakeTutorModel()), question('Write my essay on pendulums'))
    ).json()
    expect(body.kind).toBe('refused_assignment')
  })
})

describe('ai-gateway care and limits', () => {
  it('points to a trusted adult and flags the question when a learner is in distress', async () => {
    const model = createFakeTutorModel()
    const body = await (
      await ask(handlerWith(model), question('I want to die, nothing matters anymore'))
    ).json()
    expect(body.kind).toBe('support')
    expect(model.calls).toEqual([])
    const flagged = await db.query<{ flagged: boolean }>(
      `select flagged from public.ai_messages where conversation_id = $1 and role = 'learner'`,
      [body.conversation_id],
    )
    expect(flagged.rows).toEqual([{ flagged: true }])
  })

  it('still gives the support reply at the daily limit, without saving anything', async () => {
    const limited = await createAdultLearner(db, 'tutor.limited@example.test')
    await db.query(
      "update public.ai_agent_settings set daily_message_limit = 1 where agent = 'tutor'",
    )
    try {
      const handler = handlerWith(null)
      await ask(handler, question('First question'), limited)
      const blocked = await ask(handler, question('Second question'), limited)
      expect(blocked.status).toBe(429)
      expect(await blocked.json()).toEqual({ error: 'rate_limited' })

      const care = await ask(handler, question('Ek wil nie meer leef nie', 'af'), limited)
      expect(care.status).toBe(200)
      expect(await care.json()).toMatchObject({ kind: 'support', conversation_id: null })
      const count = await db.query<{ n: number }>(
        `select count(*)::integer as n from public.ai_messages m
         join public.ai_conversations c on c.id = m.conversation_id
         where c.learner_id = $1 and m.role = 'learner'`,
        [limited],
      )
      expect(count.rows[0]!.n).toBe(1)
    } finally {
      await db.query(
        "update public.ai_agent_settings set daily_message_limit = 20 where agent = 'tutor'",
      )
    }
  })

  it('needs consent for anything but the support reply', async () => {
    const minor = await createMinorLearner(db, 'tutor.minor@example.test')
    const handler = handlerWith(null)
    const blocked = await ask(handler, question('Why does a pendulum swing?'), minor)
    expect(blocked.status).toBe(403)
    expect(await blocked.json()).toEqual({ error: 'consent_required' })
    const care = await ask(handler, question('Someone is hurting me, I am not safe at home'), minor)
    expect((await care.json()).kind).toBe('support')
  })

  it('refuses requests that are not a valid Tutor question', async () => {
    const handler = handlerWith(null)
    for (const body of [
      { agent: 'planner', message: 'Hi', language: 'en' },
      { agent: 'tutor', message: '   ', language: 'en' },
      { agent: 'tutor', message: 'a'.repeat(1001), language: 'en' },
      { agent: 'tutor', message: 'Hi', language: 'fr' },
      { agent: 'tutor', message: 'Hi', language: 'en', conversation_id: 'not-a-uuid' },
    ]) {
      const response = await ask(handler, body)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'invalid_input' })
    }
    expect((await ask(handler, question('Hi'), null)).status).toBe(401)
    const get = await handler(new Request('https://functions.example.test/ai-gateway'))
    expect(get.status).toBe(400)
    const preflight = await handler(
      new Request('https://functions.example.test/ai-gateway', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.test' },
      }),
    )
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it("continues a conversation and refuses someone else's", async () => {
    const handler = handlerWith(null)
    const first = await (await ask(handler, question('One'))).json()
    const second = await (
      await ask(handler, { ...question('Two'), conversation_id: first.conversation_id })
    ).json()
    expect(second.conversation_id).toBe(first.conversation_id)
    const other = await createAdultLearner(db, 'tutor.other@example.test')
    const stolen = await ask(
      handler,
      { ...question('Three'), conversation_id: first.conversation_id },
      other,
    )
    expect(stolen.status).toBe(404)
  })
})

describe('model provider selection', () => {
  it('has no provider wired in: every setting is not configured', () => {
    for (const provider of [undefined, '', 'none', 'openai', 'anthropic', 'test-fake']) {
      const config = readTutorModelConfig((name) => (name === 'AI_PROVIDER' ? provider : undefined))
      expect(tutorModelFor(config)).toBeNull()
    }
  })

  it('reads the timeout within safe bounds', () => {
    const timeoutFor = (value: string) =>
      readTutorModelConfig((name) => (name === 'AI_TIMEOUT_MS' ? value : undefined)).timeoutMs
    expect(timeoutFor('15000')).toBe(15000)
    expect(timeoutFor('25000')).toBe(25000)
    // Never as long as the app's own 30 second timeout.
    expect(timeoutFor('30000')).toBe(20000)
    expect(timeoutFor('60000')).toBe(20000)
    expect(timeoutFor('5')).toBe(20000)
    expect(timeoutFor('abc')).toBe(20000)
  })
})
