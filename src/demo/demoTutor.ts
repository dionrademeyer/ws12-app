import { classifyQuestion } from '../../supabase/functions/_shared/tutorGuardrails'
import { maxMessageLength } from '../ai/gateway'
import { AppError } from '../data/errors'
import type { TutorRepository } from '../data/tutor'
import { localClock } from '../domain/nextWin'

const demoDailyLimit = 20

// The demo Tutor has no lessons, like the real one until Didi approves content, so it gives the
// same honest replies. It runs the same question guardrails as the ai-gateway, so a learner in
// distress sees the support reply here too. Nothing is sent or saved.
export function createDemoTutor(now: () => Date = () => new Date()): TutorRepository {
  let day = localClock(now()).today
  let usedToday = 0
  let conversation = 0

  function rollDay() {
    const today = localClock(now()).today
    if (today !== day) {
      day = today
      usedToday = 0
    }
  }

  return {
    async getTutorStatus() {
      rollDay()
      return { hasContent: false, dailyLimit: demoDailyLimit, usedToday }
    },

    async askTutor(question) {
      rollDay()
      const message = question.message.trim()
      if (message.length === 0 || message.length > maxMessageLength) {
        throw new AppError('invalid_input')
      }
      const guarded = classifyQuestion(message)
      // As on the server, the support reply still comes at the limit, without being counted.
      if (usedToday >= demoDailyLimit) {
        if (guarded !== 'support') throw new AppError('rate_limited')
        return {
          conversationId: question.conversationId,
          kind: 'support',
          text: null,
          sources: [],
          usedToday: null,
          dailyLimit: null,
        }
      }
      usedToday += 1
      if (!question.conversationId) conversation += 1
      return {
        conversationId: question.conversationId ?? `demo-conversation-${conversation}`,
        kind: guarded ?? 'no_lessons',
        text: null,
        sources: [],
        usedToday,
        dailyLimit: demoDailyLimit,
      }
    },
  }
}
