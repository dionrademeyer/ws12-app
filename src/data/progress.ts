import type { ClientEvent } from '../domain/analytics'

// Progress (Product Bible 3.9), analytics (chapter 10) and the parent weekly summary (13.3), as
// in docs/api-contract.md Sprint 5.

export interface DayMinutes {
  // A South African calendar day, YYYY-MM-DD.
  on: string
  minutes: number
}

export interface ProgressSubject {
  subjectId: string
  targetMark: number | null
  currentMark: number | null
  // Up to three logged marks, newest first.
  recentMarks: number[]
  // Every logged mark for the subject.
  markCount: number
  lastPracticeOn: string | null
  // Monday to today, and the same days of last week.
  minutesThisWeek: number
  minutesLastWeek: number
}

export interface ProgressSummary {
  today: string
  // Monday of this week and the first day of this month.
  weekStart: string
  monthStart: string
  // False until the learner's first completed task or session.
  hasActivity: boolean
  week: {
    tasksPlanned: number
    tasksDone: number
    // Accepted and learner sessions; proposals are left out.
    sessionsPlanned: number
    sessionsDone: number
    minutes: number
  }
  // Monday to Sunday of this week.
  weekDays: DayMinutes[]
  // Every day of this month.
  monthDays: DayMinutes[]
  month: { minutes: number; studyDays: number }
  streak: { current: number; longest: number }
  subjects: ProgressSubject[]
  goals: { active: number; completed: number }
  lessons: { completed: number; total: number }
  // The latest completed attempt per questionnaire, newest first.
  assessments: { questionnaireId: string; completedOn: string }[]
}

export const markKinds = ['test', 'assignment', 'practice', 'trial'] as const
export type MarkKind = (typeof markKinds)[number]

export interface SubjectMarkInput {
  subjectId: string
  mark: number
  kind: MarkKind
  // YYYY-MM-DD, from two years ago up to today.
  recordedOn: string
}

export interface ParentSummarySubject {
  subjectId: string
  name: { en: string; af: string }
  minutes: number
}

export interface ParentWeeklySummary {
  learnerId: string
  firstName: string | null
  weekStart: string
  weekEnd: string
  // True once the week is over.
  complete: boolean
  // Monday to Sunday, true on days with study. No times.
  studyDays: boolean[]
  minutes: number
  tasksDone: number
  sessionsDone: number
  lessonsCompleted: number
  currentStreak: number
  nextExam: { kind: 'trial' | 'final'; days: number } | null
  subjects: ParentSummarySubject[]
  // Suggested activities done this week, as i18n keys (never the learner's own words).
  activities: { key: string; count: number }[]
  assessmentsCompleted: number
  sharedResults: { questionnaireId: string; band: string | null }[]
}

export interface ProgressRepository {
  getProgress(): Promise<ProgressSummary>
  addSubjectMark(input: SubjectMarkInput): Promise<void>
}

export interface AnalyticsRepository {
  // Records one event. Callers do not wait on it or show its errors: analytics never gets in
  // the learner's way.
  trackEvent(event: ClientEvent): Promise<void>
}

export interface ParentSummaryRepository {
  // weekStart is a Monday, up to 12 weeks back; null for this week.
  getParentWeeklySummary(learnerId: string, weekStart?: string | null): Promise<ParentWeeklySummary>
}
