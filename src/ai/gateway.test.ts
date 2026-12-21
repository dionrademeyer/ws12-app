import { describe, expect, it, vi } from 'vitest'
import { createAiGateway, parseAgentReply } from './gateway'

const answer = {
  conversation_id: 'c1',
  kind: 'answer',
  text: 'TEST FIXTURE answer.',
  sources: [{ id: 'chunk-1', label: 'TEST 1' }],
  used_today: 3,
  daily_limit: 20,
}

describe('AI gateway client', () => {
  it('sends requests to the ai-gateway edge function', async () => {
    const invoke = vi.fn().mockResolvedValue(answer)
    const gateway = createAiGateway(invoke)
    await expect(
      gateway.ask({
        agent: 'tutor',
        message: '  What is momentum?  ',
        language: 'en',
        conversationId: null,
      }),
    ).resolves.toEqual({
      conversationId: 'c1',
      kind: 'answer',
      text: 'TEST FIXTURE answer.',
      sources: [{ id: 'chunk-1', label: 'TEST 1' }],
      usedToday: 3,
      dailyLimit: 20,
    })
    expect(invoke).toHaveBeenCalledWith('ai-gateway', {
      agent: 'tutor',
      message: 'What is momentum?',
      language: 'en',
      conversation_id: null,
    })
  })

  it('rejects empty or very long messages before calling the server', async () => {
    const invoke = vi.fn()
    const gateway = createAiGateway(invoke)
    const ask = (message: string) =>
      gateway.ask({ agent: 'tutor', message, language: 'af', conversationId: null })
    await expect(ask(' ')).rejects.toThrow(RangeError)
    await expect(ask('a'.repeat(1001))).rejects.toThrow(RangeError)
    expect(invoke).not.toHaveBeenCalled()
  })

  it('rejects a reply with an unexpected shape', async () => {
    const gateway = createAiGateway(vi.fn().mockResolvedValue({ text: 'no sources' }))
    await expect(
      gateway.ask({ agent: 'tutor', message: 'Hi', language: 'en', conversationId: null }),
    ).rejects.toThrow(/unexpected reply/)
  })
})

describe('parseAgentReply', () => {
  const fixed = { ...answer, kind: 'no_content', text: null, sources: [] }

  it('accepts fixed replies with no text or sources', () => {
    expect(parseAgentReply(fixed)).toMatchObject({ kind: 'no_content', text: null, sources: [] })
    expect(
      parseAgentReply({ ...fixed, kind: 'support', conversation_id: null, used_today: null }),
    ).toMatchObject({ kind: 'support', conversationId: null, usedToday: null })
  })

  it('never shows text or sources on a fixed reply', () => {
    expect(
      parseAgentReply({ ...fixed, text: 'Invented text', sources: answer.sources }),
    ).toMatchObject({ text: null, sources: [] })
  })

  it('refuses an answer without sources or text, and unknown kinds', () => {
    expect(parseAgentReply({ ...answer, sources: [] })).toBeNull()
    expect(parseAgentReply({ ...answer, text: ' ' })).toBeNull()
    expect(parseAgentReply({ ...answer, kind: 'guess' })).toBeNull()
    expect(parseAgentReply({ ...answer, sources: [{ id: 1 }] })).toBeNull()
    expect(parseAgentReply(null)).toBeNull()
  })
})
