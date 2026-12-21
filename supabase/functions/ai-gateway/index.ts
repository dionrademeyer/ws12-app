import { serviceClient, userClient } from '../_shared/clients.ts'
import { createAiGatewayHandler, type Retrieval, type TutorTurn } from '../_shared/aiGateway.ts'
import { codedOrThrow, parseOrigins } from '../_shared/http.ts'
import { readTutorModelConfig, tutorModelFor } from '../_shared/tutorModel.ts'

const service = serviceClient()
const env = (name: string) => Deno.env.get(name)
const modelConfig = readTutorModelConfig(env)

interface TurnRow {
  conversation_id: string
  question_id: string
  used_today: number
  daily_limit: number
  grade: number | null
}

interface RetrievalRow {
  available: number
  chunks: { id: string; source_label: string; text: string }[]
}

const handler = createAiGatewayHandler({
  allowedOrigins: parseOrigins(env('ALLOWED_ORIGINS')),
  model: tutorModelFor(modelConfig),
  timeoutMs: modelConfig.timeoutMs,
  async beginTurn(authorization, conversationId, question): Promise<TutorTurn> {
    const { data, error } = await userClient(authorization).rpc('tutor_begin_turn', {
      p_conversation_id: conversationId,
      p_question: question,
    })
    codedOrThrow(error)
    const row = data as TurnRow
    return {
      conversationId: row.conversation_id,
      questionId: row.question_id,
      usedToday: row.used_today,
      dailyLimit: row.daily_limit,
      grade: row.grade,
    }
  },
  async retrieve(authorization, question, language): Promise<Retrieval> {
    const { data, error } = await userClient(authorization).rpc('retrieve_tutor_content', {
      p_question: question,
      p_language: language,
    })
    codedOrThrow(error)
    const row = data as RetrievalRow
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
    const { error } = await service.rpc('tutor_record_reply', {
      p_question_id: questionId,
      p_kind: kind,
      p_text: text,
      p_source_chunk_ids: sourceIds,
    })
    codedOrThrow(error)
  },
})

Deno.serve(handler)
