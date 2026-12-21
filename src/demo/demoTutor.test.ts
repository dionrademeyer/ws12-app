import { describe, expect, it } from 'vitest'
import { createDemoTutor } from './demoTutor'

const question = (message: string, conversationId: string | null = null) => ({
  message,
  language: 'en' as const,
  conversationId,
})

describe('demo Tutor', () => {
  it('has no lessons and says so honestly', async () => {
    const tutor = createDemoTutor()
    await expect(tutor.getTutorStatus('en')).resolves.toEqual({
      hasContent: false,
      dailyLimit: 20,
      usedToday: 0,
    })
    const reply = await tutor.askTutor(question('What is momentum?'))
    expect(reply).toMatchObject({ kind: 'no_lessons', text: null, sources: [], usedToday: 1 })
    const next = await tutor.askTutor(question('And entropy?', reply.conversationId))
    expect(next.conversationId).toBe(reply.conversationId)
  })

  it('runs the same guardrails as the gateway', async () => {
    const tutor = createDemoTutor()
    expect((await tutor.askTutor(question('I want to die'))).kind).toBe('support')
    expect((await tutor.askTutor(question('Make up a quote'))).kind).toBe('refused_fabrication')
    expect((await tutor.askTutor(question('Write my essay'))).kind).toBe('refused_assignment')
  })

  it('stops at the daily limit, except for the support reply, and resets the next day', async () => {
    let now = new Date('2026-12-21T08:00:00Z')
    const tutor = createDemoTutor(() => now)
    for (let index = 0; index < 20; index += 1) await tutor.askTutor(question(`Question ${index}`))
    await expect(tutor.askTutor(question('One more'))).rejects.toMatchObject({
      code: 'rate_limited',
    })
    await expect(tutor.askTutor(question('I want to die'))).resolves.toMatchObject({
      kind: 'support',
      usedToday: null,
    })
    now = new Date('2026-12-22T08:00:00Z')
    await expect(tutor.getTutorStatus('en')).resolves.toMatchObject({ usedToday: 0 })
  })

  it('refuses an empty question', async () => {
    await expect(createDemoTutor().askTutor(question('  '))).rejects.toMatchObject({
      code: 'invalid_input',
    })
  })
})
