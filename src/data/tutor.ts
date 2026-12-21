import type { AgentReply } from '../ai/gateway'
import type { Language } from '../domain/language'

// The AI Tutor (Product Bible 3.10 and 7.4, docs/api-contract.md "AI Tutor (Sprint 6)").

export interface TutorStatus {
  // False until Didi has approved WS12 content in this language for the Tutor.
  hasContent: boolean
  dailyLimit: number
  usedToday: number
}

export interface TutorQuestion {
  message: string
  language: Language
  conversationId: string | null
}

export type TutorReply = AgentReply

export interface TutorRepository {
  getTutorStatus(language: Language): Promise<TutorStatus>
  askTutor(question: TutorQuestion): Promise<TutorReply>
}
