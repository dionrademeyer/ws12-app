import type { SupabaseClient } from '@supabase/supabase-js'
import { goalTypes, type Goal, type GoalStatus, type GoalType } from '../domain/goals'
import { studyBands, type StudyBand } from '../domain/onboarding'
import type { SessionSource, SessionStatus } from '../domain/planner'
import { saDay } from '../domain/saTime'
import type { SessionUser } from './auth'
import { AppError } from './errors'
import type {
  GoalChanges,
  GoalRepository,
  PlannerRepository,
  SessionCompletion,
  StudyPreferences,
  StudySession,
  StudySessionChanges,
} from './productivity'
import { fromPostgrestError } from './supabaseErrors'

interface GoalRow {
  id: string
  type: string
  subject_id: string | null
  title: string
  current_value: number | string | null
  target_value: number | string | null
  deadline: string | null
  status: GoalStatus
  created_at?: string | null
}

interface SessionRow {
  id: string
  subject_id: string | null
  activity: string
  starts_at: string
  duration_minutes: number
  notes: string | null
  status: SessionStatus
  source: SessionSource
  completed_at: string | null
}

interface SessionCompletionRow {
  session_id: string
  status: SessionStatus
  completed_at: string | null
  current_streak: number | null
  longest_streak: number | null
  last_active_on: string | null
  milestone: number | null
  sessions_today: number | null
  sessions_done_today: number | null
}

interface PreferencesRow {
  study_days: number[] | null
  study_times: string[] | null
}

const goalColumns =
  'id, type, subject_id, title, current_value, target_value, deadline, status, created_at'
const sessionColumns =
  'id, subject_id, activity, starts_at, duration_minutes, notes, status, source, completed_at'

// PostgREST may send a numeric column as text, so values are read as numbers either way.
function toNumber(value: number | string | null): number | null {
  if (value === null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function toGoal(row: GoalRow): Goal {
  return {
    id: row.id,
    type: (goalTypes as readonly string[]).includes(row.type) ? (row.type as GoalType) : 'personal',
    subjectId: row.subject_id,
    title: row.title,
    currentValue: toNumber(row.current_value) ?? 0,
    targetValue: toNumber(row.target_value),
    deadline: row.deadline,
    status: row.status,
    ...(row.created_at ? { createdOn: saDay(row.created_at) } : {}),
  }
}

function toSession(row: SessionRow): StudySession {
  return {
    id: row.id,
    subjectId: row.subject_id,
    activity: row.activity,
    startsAt: row.starts_at,
    durationMinutes: row.duration_minutes,
    notes: row.notes,
    status: row.status,
    source: row.source,
    completedAt: row.completed_at,
  }
}

function goalFields(changes: GoalChanges): Record<string, unknown> {
  const fields: Record<string, unknown> = {}
  if (changes.type !== undefined) fields.type = changes.type
  if (changes.subjectId !== undefined) fields.subject_id = changes.subjectId
  if (changes.title !== undefined) fields.title = changes.title.trim()
  if (changes.currentValue !== undefined) fields.current_value = changes.currentValue
  if (changes.targetValue !== undefined) fields.target_value = changes.targetValue
  if (changes.deadline !== undefined) fields.deadline = changes.deadline
  if (changes.status !== undefined) fields.status = changes.status
  return fields
}

function sessionFields(changes: StudySessionChanges): Record<string, unknown> {
  const fields: Record<string, unknown> = {}
  if (changes.subjectId !== undefined) fields.subject_id = changes.subjectId
  if (changes.activity !== undefined) fields.activity = changes.activity.trim()
  if (changes.startsAt !== undefined) fields.starts_at = changes.startsAt
  if (changes.durationMinutes !== undefined) fields.duration_minutes = changes.durationMinutes
  if (changes.notes !== undefined) fields.notes = changes.notes?.trim() || null
  return fields
}

function firstRow<T>(data: T | T[] | null): T | null {
  if (Array.isArray(data)) return data[0] ?? null
  return data ?? null
}

export function createProductivityRepository(
  client: SupabaseClient,
  user: SessionUser,
): GoalRepository & PlannerRepository {
  async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await client.rpc(fn, args)
    if (error) throw fromPostgrestError(error)
    return data as T
  }

  function check(result: { error: unknown }) {
    if (result.error) throw fromPostgrestError(result.error as Record<string, unknown>)
  }

  return {
    async listGoals(): Promise<Goal[]> {
      const result = await client
        .from('goals')
        .select(goalColumns)
        .eq('learner_id', user.id)
        .order('created_at')
      check(result)
      return ((result.data ?? []) as GoalRow[]).map(toGoal)
    },

    async createGoal(input): Promise<Goal> {
      const result = await client
        .from('goals')
        .insert({ learner_id: user.id, ...goalFields(input) })
        .select(goalColumns)
        .single()
      check(result)
      return toGoal(result.data as GoalRow)
    },

    async updateGoal(goalId, changes): Promise<Goal> {
      const result = await client
        .from('goals')
        .update(goalFields(changes))
        .eq('id', goalId)
        .eq('learner_id', user.id)
        .select(goalColumns)
        .single()
      check(result)
      return toGoal(result.data as GoalRow)
    },

    async deleteGoal(goalId): Promise<void> {
      check(await client.from('goals').delete().eq('id', goalId).eq('learner_id', user.id))
    },

    // A learner who skipped the study days and times in onboarding has no row yet.
    async getStudyPreferences(): Promise<StudyPreferences> {
      const result = await client
        .from('learner_preferences')
        .select('study_days, study_times')
        .eq('learner_id', user.id)
      check(result)
      const row = ((result.data ?? []) as PreferencesRow[])[0]
      return {
        studyDays: (row?.study_days ?? []).filter((day) => day >= 1 && day <= 7),
        studyTimes: (row?.study_times ?? []).filter((band): band is StudyBand =>
          (studyBands as readonly string[]).includes(band),
        ),
      }
    },

    async listSessions(from, to): Promise<StudySession[]> {
      const rows =
        (await rpc<SessionRow[] | null>('my_study_sessions', {
          p_from: from,
          p_to: to,
        })) ?? []
      return rows.map(toSession)
    },

    async createSession(input): Promise<StudySession> {
      const result = await client
        .from('study_sessions')
        .insert({ learner_id: user.id, ...sessionFields(input) })
        .select(sessionColumns)
        .single()
      check(result)
      return toSession(result.data as SessionRow)
    },

    async updateSession(sessionId, changes): Promise<StudySession> {
      const result = await client
        .from('study_sessions')
        .update(sessionFields(changes))
        .eq('id', sessionId)
        .eq('learner_id', user.id)
        .select(sessionColumns)
        .single()
      check(result)
      return toSession(result.data as SessionRow)
    },

    async deleteSession(sessionId): Promise<void> {
      check(
        await client.from('study_sessions').delete().eq('id', sessionId).eq('learner_id', user.id),
      )
    },

    async completeSession(sessionId, completed): Promise<SessionCompletion> {
      const row = firstRow(
        await rpc<SessionCompletionRow | SessionCompletionRow[]>('complete_study_session', {
          p_session_id: sessionId,
          p_completed: completed,
        }),
      )
      if (!row) throw new AppError('unknown')
      return {
        sessionId: row.session_id,
        status: row.status,
        completedAt: row.completed_at,
        streak: {
          current: row.current_streak ?? 0,
          longest: row.longest_streak ?? 0,
          lastActiveOn: row.last_active_on,
        },
        milestone: row.milestone ?? null,
        sessionsToday: row.sessions_today ?? 0,
        sessionsDoneToday: row.sessions_done_today ?? 0,
      }
    },

    async acceptProposal(sessionId): Promise<StudySession> {
      const row = firstRow(
        await rpc<SessionRow | SessionRow[]>('accept_session_proposal', {
          p_session_id: sessionId,
        }),
      )
      if (!row) throw new AppError('unknown')
      return toSession(row)
    },

    rejectProposal: (sessionId) =>
      rpc<void>('reject_session_proposal', { p_session_id: sessionId }),

    async createStarterPlan(slots): Promise<StudySession[]> {
      const rows =
        (await rpc<SessionRow[] | null>('create_starter_plan', {
          p_slots: slots.map((slot) => ({
            starts_at: slot.startsAt,
            duration_minutes: slot.durationMinutes,
            activity: slot.activity,
            subject_id: slot.subjectId,
          })),
        })) ?? []
      return rows.map(toSession)
    },
  }
}
