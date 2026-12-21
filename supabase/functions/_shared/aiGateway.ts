// ai-gateway: the only way the app reaches an AI agent (Product Bible 7.2 and 7.4). Version 1 has
// one agent, the Tutor. For each question the gateway:
//   1. checks the guardrails on the question (distress, assignments, invented content),
//   2. starts the turn in the database with the learner's session (consent, daily limit),
//   3. retrieves approved WS12 chunks in the learner's language,
//   4. asks the model, only when one is configured and something relevant was retrieved,
//   5. checks the answer against the sources, and saves the reply with the service role.
// Fixed replies (no lessons yet, I don't know, support, refusals, not configured) are sent as a
// kind; the app shows them from its English and Afrikaans strings. Nothing personal is logged.

import {
  CodedError,
  corsHeaders,
  errorResponse,
  errorSummary,
  jsonResponse,
  readJsonObject,
} from './http.ts'
import { answerIsGrounded, classifyQuestion, type RetrievedChunk } from './tutorGuardrails.ts'
import { modelInput, type TutorModel } from './tutorModel.ts'

export const maxQuestionLength = 1000

export const replyKinds = [
  'answer',
  'no_lessons',
  'no_content',
  'not_configured',
  'support',
  'refused_fabrication',
  'refused_assignment',
] as const

export type ReplyKind = (typeof replyKinds)[number]

export interface TutorTurn {
  conversationId: string
  questionId: string
  usedToday: number
  dailyLimit: number
  grade: number | null
}

export interface Retrieval {
  // How many approved chunks the learner could retrieve in this language at all.
  available: number
  chunks: RetrievedChunk[]
}

export interface AiGatewayDeps {
  allowedOrigins: string[]
  // null until Didi chooses a provider: every answerable question gets not_configured.
  model: TutorModel | null
  timeoutMs: number
  // public.tutor_begin_turn with the caller's session. Throws a CodedError for not_signed_in,
  // consent_required, rate_limited, not_found or invalid_input.
  beginTurn(
    authorization: string,
    conversationId: string | null,
    question: string,
  ): Promise<TutorTurn>
  // public.retrieve_tutor_content with the caller's session.
  retrieve(authorization: string, question: string, language: 'en' | 'af'): Promise<Retrieval>
  // public.tutor_record_reply with the service role.
  recordReply(
    questionId: string,
    kind: ReplyKind,
    text: string | null,
    sourceIds: string[],
  ): Promise<void>
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface TutorRequest {
  question: string
  language: 'en' | 'af'
  conversationId: string | null
}

function parseTutorRequest(body: Record<string, unknown> | null): TutorRequest | null {
  if (!body || body.agent !== 'tutor') return null
  const question = typeof body.message === 'string' ? body.message.trim() : ''
  if (question.length === 0 || question.length > maxQuestionLength) return null
  if (body.language !== 'en' && body.language !== 'af') return null
  const conversationId = body.conversation_id ?? null
  if (
    conversationId !== null &&
    (typeof conversationId !== 'string' || !uuidPattern.test(conversationId))
  ) {
    return null
  }
  return { question, language: body.language, conversationId }
}

interface Reply {
  conversationId: string | null
  kind: ReplyKind
  text: string | null
  sources: RetrievedChunk[]
  usedToday: number | null
  dailyLimit: number | null
}

function replyResponse(reply: Reply, cors: Record<string, string>): Response {
  return jsonResponse(
    200,
    {
      conversation_id: reply.conversationId,
      kind: reply.kind,
      text: reply.text,
      sources: reply.sources.map((chunk) => ({ id: chunk.id, label: chunk.sourceLabel })),
      used_today: reply.usedToday,
      daily_limit: reply.dailyLimit,
    },
    cors,
  )
}

export function createAiGatewayHandler(deps: AiGatewayDeps) {
  return async (request: Request): Promise<Response> => {
    const cors = corsHeaders(request, deps.allowedOrigins)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    try {
      return await answer(deps, request, cors)
    } catch (error) {
      if (error instanceof CodedError) return errorResponse(error.code, {}, cors)
      console.error('ai-gateway failed', errorSummary(error))
      return jsonResponse(500, { error: 'server_error' }, cors)
    }
  }
}

async function answer(
  deps: AiGatewayDeps,
  request: Request,
  cors: Record<string, string>,
): Promise<Response> {
  if (request.method !== 'POST') return errorResponse('invalid_input', {}, cors)

  const authorization = request.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return errorResponse('not_signed_in', {}, cors)

  const parsed = parseTutorRequest(await readJsonObject(request))
  if (!parsed) return errorResponse('invalid_input', {}, cors)

  const guarded = classifyQuestion(parsed.question)

  let turn: TutorTurn
  try {
    turn = await deps.beginTurn(authorization, parsed.conversationId, parsed.question)
  } catch (error) {
    // Care comes first: a learner in distress always gets the support reply, even at the daily
    // limit or before consent. Nothing is saved in that case.
    const blocked =
      error instanceof CodedError && ['rate_limited', 'consent_required'].includes(error.code)
    if (guarded === 'support' && blocked) {
      return replyResponse(
        {
          conversationId: parsed.conversationId,
          kind: 'support',
          text: null,
          sources: [],
          usedToday: null,
          dailyLimit: null,
        },
        cors,
      )
    }
    throw error
  }

  const reply = async (
    kind: ReplyKind,
    text: string | null = null,
    sources: RetrievedChunk[] = [],
  ) => {
    await deps.recordReply(
      turn.questionId,
      kind,
      text,
      sources.map((chunk) => chunk.id),
    )
    return replyResponse(
      {
        conversationId: turn.conversationId,
        kind,
        text,
        sources,
        usedToday: turn.usedToday,
        dailyLimit: turn.dailyLimit,
      },
      cors,
    )
  }

  if (guarded) return reply(guarded)

  const retrieval = await deps.retrieve(authorization, parsed.question, parsed.language)
  if (retrieval.available === 0) return reply('no_lessons')
  if (retrieval.chunks.length === 0) return reply('no_content')
  const model = deps.model
  if (!model) return reply('not_configured')

  const output = await withTimeout(deps.timeoutMs, (signal) =>
    model.generate(
      modelInput(parsed.question, parsed.language, turn.grade, retrieval.chunks),
      signal,
    ),
  )
  const text = output.text?.trim() ?? ''
  const sourceIds = [...new Set(output.sourceIds)]
  if (!answerIsGrounded(text, sourceIds, retrieval.chunks)) return reply('no_content')

  const used = retrieval.chunks.filter((chunk) => sourceIds.includes(chunk.id))
  return reply('answer', text, used)
}

async function withTimeout<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('model timed out'))
    }, ms)
  })
  try {
    return await Promise.race([work(controller.signal), timeout])
  } finally {
    clearTimeout(timer)
  }
}
