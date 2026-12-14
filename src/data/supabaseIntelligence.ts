import type { SupabaseClient } from '@supabase/supabase-js'
import { eventProps } from '../domain/analytics'
import type { SessionUser } from './auth'
import type {
  AnalyticsRepository,
  DayMinutes,
  ParentSummaryRepository,
  ParentWeeklySummary,
  ProgressRepository,
  ProgressSummary,
} from './progress'
import { fromPostgrestError } from './supabaseErrors'

// The shapes my_progress() and parent_weekly_summary() return (docs/api-contract.md Sprint 5).

interface ProgressJson {
  today: string
  week_start: string
  month_start: string
  has_activity: boolean
  week: {
    tasks_planned: number
    tasks_done: number
    sessions_planned: number
    sessions_done: number
    minutes: number
  }
  week_days: DayMinutes[] | null
  month_days: DayMinutes[] | null
  month: { minutes: number; study_days: number }
  streak: { current: number; longest: number }
  subjects: {
    subject_id: string
    target_mark: number | null
    current_mark: number | null
    recent_marks: (number | string)[] | null
    mark_count: number
    last_practice_on: string | null
    minutes_this_week: number
    minutes_last_week: number
  }[]
  goals: { active: number; completed: number }
  lessons: { completed: number; total: number }
  assessments: { questionnaire_id: string; completed_on: string }[] | null
}

interface WeeklySummaryJson {
  learner_id: string
  first_name: string | null
  week_start: string
  week_end: string
  complete: boolean
  study_days: boolean[]
  minutes: number
  tasks_done: number
  sessions_done: number
  lessons_completed: number
  current_streak: number
  next_exam: { kind: 'trial' | 'final'; days: number } | null
  subjects: { subject_id: string; name_en: string; name_af: string; minutes: number }[] | null
  activities: { key: string; count: number }[] | null
  assessments_completed: number
  shared_results: { questionnaire_id: string; band: string | null }[] | null
}

// PostgREST may send numeric marks as text.
function toNumber(value: number | string): number {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

export function toProgressSummary(json: ProgressJson): ProgressSummary {
  return {
    today: json.today,
    weekStart: json.week_start,
    monthStart: json.month_start,
    hasActivity: json.has_activity,
    week: {
      tasksPlanned: json.week.tasks_planned,
      tasksDone: json.week.tasks_done,
      sessionsPlanned: json.week.sessions_planned,
      sessionsDone: json.week.sessions_done,
      minutes: json.week.minutes,
    },
    weekDays: json.week_days ?? [],
    monthDays: json.month_days ?? [],
    month: { minutes: json.month.minutes, studyDays: json.month.study_days },
    streak: { current: json.streak.current, longest: json.streak.longest },
    subjects: json.subjects.map((subject) => ({
      subjectId: subject.subject_id,
      targetMark: subject.target_mark,
      currentMark: subject.current_mark,
      recentMarks: (subject.recent_marks ?? []).map(toNumber),
      markCount: subject.mark_count,
      lastPracticeOn: subject.last_practice_on,
      minutesThisWeek: subject.minutes_this_week,
      minutesLastWeek: subject.minutes_last_week,
    })),
    goals: { active: json.goals.active, completed: json.goals.completed },
    lessons: { completed: json.lessons.completed, total: json.lessons.total },
    assessments: (json.assessments ?? []).map((entry) => ({
      questionnaireId: entry.questionnaire_id,
      completedOn: entry.completed_on,
    })),
  }
}

export function toParentWeeklySummary(json: WeeklySummaryJson): ParentWeeklySummary {
  return {
    learnerId: json.learner_id,
    firstName: json.first_name,
    weekStart: json.week_start,
    weekEnd: json.week_end,
    complete: json.complete,
    studyDays: json.study_days,
    minutes: json.minutes,
    tasksDone: json.tasks_done,
    sessionsDone: json.sessions_done,
    lessonsCompleted: json.lessons_completed,
    currentStreak: json.current_streak,
    nextExam: json.next_exam,
    subjects: (json.subjects ?? []).map((subject) => ({
      subjectId: subject.subject_id,
      name: { en: subject.name_en, af: subject.name_af },
      minutes: subject.minutes,
    })),
    activities: json.activities ?? [],
    assessmentsCompleted: json.assessments_completed,
    sharedResults: (json.shared_results ?? []).map((result) => ({
      questionnaireId: result.questionnaire_id,
      band: result.band,
    })),
  }
}

export function createIntelligenceRepository(
  client: SupabaseClient,
  user: SessionUser,
): ProgressRepository & AnalyticsRepository & ParentSummaryRepository {
  async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    const { data, error } = await client.rpc(fn, args)
    if (error) throw fromPostgrestError(error)
    return data as T
  }

  return {
    async getProgress() {
      return toProgressSummary(await rpc<ProgressJson>('my_progress'))
    },

    async addSubjectMark(input) {
      const result = await client.from('subject_marks').insert({
        learner_id: user.id,
        subject_id: input.subjectId,
        mark: input.mark,
        kind: input.kind,
        recorded_on: input.recordedOn,
      })
      if (result.error) throw fromPostgrestError(result.error as unknown as Record<string, unknown>)
    },

    async trackEvent(event) {
      const result = await client
        .from('analytics_events')
        .insert({ user_id: user.id, event: event.name, props: eventProps(event) })
      if (result.error) throw fromPostgrestError(result.error as unknown as Record<string, unknown>)
    },

    async getParentWeeklySummary(learnerId, weekStart = null) {
      return toParentWeeklySummary(
        await rpc<WeeklySummaryJson>('parent_weekly_summary', {
          p_learner_id: learnerId,
          p_week_start: weekStart,
        }),
      )
    },
  }
}
