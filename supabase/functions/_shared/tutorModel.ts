// The model provider adapter (Product Bible 7.2). Didi has not chosen a provider yet, so no real
// provider is wired in: every AI_PROVIDER value gives "not configured" and the gateway answers
// with the fixed not_configured reply. A provider is added by writing one TutorModel and listing
// it in tutorModelFor. Tests use a fake model of their own; it is never part of a function.

import type { EnvReader } from './http.ts'
import type { RetrievedChunk } from './tutorGuardrails.ts'

// The only things a model ever receives: no name, no email, no ids that point at the learner.
export interface TutorModelInput {
  instructions: string
  question: string
  language: 'en' | 'af'
  grade: 11 | 12 | null
  sources: { id: string; text: string }[]
}

export interface TutorModelOutput {
  // null when the model finds no answer in the sources.
  text: string | null
  // The ids of the sources the answer uses, taken from the input.
  sourceIds: string[]
}

export interface TutorModel {
  readonly provider: string
  generate(input: TutorModelInput, signal: AbortSignal): Promise<TutorModelOutput>
}

// Rules every provider adapter sends as its instructions. The gateway checks the answer again
// afterwards (answerIsGrounded), so a model that ignores them cannot get invented text through.
export const tutorInstructions = [
  'You are the WS12 study Tutor for South African Grade 11 and 12 learners.',
  'Answer only from the numbered sources given. Do not add facts, examples, numbers or quotations that are not in the sources.',
  'If the sources do not answer the question, reply with no answer.',
  'Never write lessons, quotes, statistics or testimonials of your own, and never present anything as written by the author.',
  'For a quiz, use only quiz questions that appear in the sources, word for word. Never write new questions; if there are none, say so and offer to explain the lesson instead.',
  'Never claim to be the author, a teacher, a parent or a counsellor. Suggest asking a teacher when unsure.',
  'Do not write assignments for the learner to hand in; explain instead.',
  'Do not ask for personal details.',
  'Reply in the language of the question (English or Afrikaans), in short, clear sentences.',
  'List the ids of the sources you used.',
].join('\n')

// The app gives up after 30 seconds (src/data/supabaseTutor.ts), so the model must time out
// well before that and the gateway can still answer with server_error.
export const maxModelTimeoutMs = 25000

export interface TutorModelConfig {
  provider: string
  timeoutMs: number
}

export function readTutorModelConfig(env: EnvReader): TutorModelConfig {
  const timeout = Number(env('AI_TIMEOUT_MS') ?? '')
  return {
    provider: (env('AI_PROVIDER') ?? 'none').trim().toLowerCase() || 'none',
    timeoutMs:
      Number.isInteger(timeout) && timeout >= 1000 && timeout <= maxModelTimeoutMs
        ? timeout
        : 20000,
  }
}

// No provider is approved yet, so every name, including "none", is not configured. An approved
// provider gets its own case here.
export function tutorModelFor(config: TutorModelConfig): TutorModel | null {
  switch (config.provider) {
    default:
      return null
  }
}

export function modelInput(
  question: string,
  language: 'en' | 'af',
  grade: number | null,
  chunks: readonly RetrievedChunk[],
): TutorModelInput {
  return {
    instructions: tutorInstructions,
    question,
    language,
    grade: grade === 11 || grade === 12 ? grade : null,
    sources: chunks.map((chunk) => ({ id: chunk.id, text: chunk.text })),
  }
}
