import type { Language } from '../domain/language'

// The browser never calls a model directly. Every agent request goes to the ai-gateway edge
// function (Product Bible 7.2), which holds any model keys and answers only from approved WS12
// content (docs/api-contract.md, "AI Tutor (Sprint 6)").

export type AgentName = 'tutor'

export const replyKinds = [
  'answer',
  'no_lessons',
  'no_content',
  'not_configured',
  'support',
  'refused_fabrication',
  'refused_assignment',
] as const

// 'answer' carries text from approved sources. Every other kind is a fixed reply the app shows
// from its English and Afrikaans strings.
export type ReplyKind = (typeof replyKinds)[number]

export interface AgentRequest {
  agent: AgentName
  message: string
  language: Language
  conversationId: string | null
}

export interface ReplySource {
  id: string
  // For example "MLS 14", shown as "From MLS 14".
  label: string
}

export interface AgentReply {
  // null only for a support reply that could not be saved (for example at the daily limit).
  conversationId: string | null
  kind: ReplyKind
  text: string | null
  sources: ReplySource[]
  usedToday: number | null
  dailyLimit: number | null
}

export type InvokeEdgeFunction = (name: string, body: unknown) => Promise<unknown>

export const maxMessageLength = 1000

const isNumberOrNull = (value: unknown) => value === null || typeof value === 'number'

export function parseAgentReply(value: unknown): AgentReply | null {
  if (typeof value !== 'object' || value === null) return null
  const reply = value as Record<string, unknown>
  const kind = reply.kind
  if (typeof kind !== 'string' || !(replyKinds as readonly string[]).includes(kind)) return null
  if (reply.conversation_id !== null && typeof reply.conversation_id !== 'string') return null
  if (reply.text !== null && typeof reply.text !== 'string') return null
  if (kind === 'answer' && (typeof reply.text !== 'string' || reply.text.trim() === '')) return null
  if (!isNumberOrNull(reply.used_today) || !isNumberOrNull(reply.daily_limit)) return null
  if (!Array.isArray(reply.sources)) return null
  const sources: ReplySource[] = []
  for (const source of reply.sources as unknown[]) {
    const entry = source as Record<string, unknown> | null
    if (typeof entry?.id !== 'string' || typeof entry.label !== 'string') return null
    sources.push({ id: entry.id, label: entry.label })
  }
  if (kind === 'answer' && sources.length === 0) return null
  return {
    conversationId: reply.conversation_id as string | null,
    kind: kind as ReplyKind,
    text: kind === 'answer' ? (reply.text as string) : null,
    sources: kind === 'answer' ? sources : [],
    usedToday: reply.used_today as number | null,
    dailyLimit: reply.daily_limit as number | null,
  }
}

export function createAiGateway(invoke: InvokeEdgeFunction) {
  return {
    async ask(request: AgentRequest): Promise<AgentReply> {
      const message = request.message.trim()
      if (message.length === 0 || message.length > maxMessageLength) {
        throw new RangeError(`message must be 1 to ${maxMessageLength} characters`)
      }
      const reply = parseAgentReply(
        await invoke('ai-gateway', {
          agent: request.agent,
          message,
          language: request.language,
          conversation_id: request.conversationId,
        }),
      )
      if (!reply) throw new Error('ai-gateway returned an unexpected reply')
      return reply
    },
  }
}
