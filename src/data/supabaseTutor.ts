import type { SupabaseClient } from '@supabase/supabase-js'
import { createAiGateway } from '../ai/gateway'
import { AppError } from './errors'
import { fromFunctionError, fromPostgrestError } from './supabaseErrors'
import type { TutorRepository, TutorStatus } from './tutor'

// A slow model or connection gives up after this long, so the screen can offer a retry.
export const tutorTimeoutMs = 30000

interface TutorStatusJson {
  has_content: boolean
  daily_limit: number
  used_today: number
}

export function createTutorRepository(client: SupabaseClient): TutorRepository {
  const gateway = createAiGateway(async (name, body) => {
    const { data, error } = await client.functions.invoke(name, {
      body: body as Record<string, unknown>,
      signal: AbortSignal.timeout(tutorTimeoutMs),
    })
    if (error) throw await fromFunctionError(error)
    return data
  })

  return {
    async getTutorStatus(language): Promise<TutorStatus> {
      const { data, error } = await client.rpc('tutor_status', { p_language: language })
      if (error) throw fromPostgrestError(error)
      const row = data as TutorStatusJson
      return {
        hasContent: row.has_content,
        dailyLimit: row.daily_limit,
        usedToday: row.used_today,
      }
    },

    async askTutor(question) {
      try {
        return await gateway.ask({ agent: 'tutor', ...question })
      } catch (error) {
        if (error instanceof AppError) throw error
        if (error instanceof RangeError) throw new AppError('invalid_input', { cause: error })
        throw new AppError('unknown', { cause: error })
      }
    },
  }
}
