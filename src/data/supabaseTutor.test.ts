import { describe, expect, it } from 'vitest'
import { fakeClient } from '../test/fakeSupabaseClient'
import { AppError } from './errors'
import { createSupabaseRepository } from './supabaseRepository'

const user = { id: 'user-1', email: 'a@example.com', emailVerified: true }

describe('Supabase Tutor repository', () => {
  it('reads the Tutor status for the language', async () => {
    const { client, raw } = fakeClient({
      rpc: () => ({ data: { has_content: false, daily_limit: 20, used_today: 3 }, error: null }),
    })
    await expect(createSupabaseRepository(client, user).getTutorStatus('af')).resolves.toEqual({
      hasContent: false,
      dailyLimit: 20,
      usedToday: 3,
    })
    expect(raw.rpc).toHaveBeenCalledWith('tutor_status', { p_language: 'af' })
  })

  it('asks the ai-gateway with the question and language only', async () => {
    const { client, raw } = fakeClient({
      invoke: () => ({
        data: {
          conversation_id: 'c1',
          kind: 'no_lessons',
          text: null,
          sources: [],
          used_today: 1,
          daily_limit: 20,
        },
        error: null,
      }),
    })
    const reply = await createSupabaseRepository(client, user).askTutor({
      message: ' Why? ',
      language: 'en',
      conversationId: null,
    })
    expect(reply).toMatchObject({ conversationId: 'c1', kind: 'no_lessons', usedToday: 1 })
    const [name, options] = raw.functions.invoke.mock.calls[0]!
    expect(name).toBe('ai-gateway')
    expect((options as { body: unknown }).body).toEqual({
      agent: 'tutor',
      message: 'Why?',
      language: 'en',
      conversation_id: null,
    })
  })

  it('turns a gateway error into its code', async () => {
    const { client } = fakeClient({
      invoke: () => ({
        data: null,
        error: {
          name: 'FunctionsHttpError',
          context: new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429 }),
        },
      }),
    })
    const ask = createSupabaseRepository(client, user).askTutor({
      message: 'Why?',
      language: 'en',
      conversationId: null,
    })
    await expect(ask).rejects.toEqual(new AppError('rate_limited'))
  })

  it('reports an unexpected reply as unknown', async () => {
    const { client } = fakeClient({ invoke: () => ({ data: { kind: 'guess' }, error: null }) })
    await expect(
      createSupabaseRepository(client, user).askTutor({
        message: 'Why?',
        language: 'en',
        conversationId: null,
      }),
    ).rejects.toMatchObject({ code: 'unknown' })
  })
})
