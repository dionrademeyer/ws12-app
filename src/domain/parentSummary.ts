// The parent weekly progress update (Product Bible 13.2 and 13.3), as text in the parent's
// language. Short enough to read in a message preview, built only from the summary fields the
// database returns. Suggested activities arrive as i18n keys and are translated here; nothing
// else from the learner's planner reaches the parent. This only prepares the text: sending it
// needs Didi's approval.

import type { Language } from './language'
import { isPlannerActivityKey } from './planner'
import { hoursAndMinutes } from './progress'

export interface ParentSummaryInput {
  firstName: string | null
  weekStart: string
  weekEnd: string
  studyDays: boolean[]
  minutes: number
  tasksDone: number
  sessionsDone: number
  lessonsCompleted: number
  currentStreak: number
  nextExam: { kind: 'trial' | 'final'; days: number } | null
  subjects: { name: { en: string; af: string }; minutes: number }[]
  activities: { key: string; count: number }[]
  assessmentsCompleted: number
}

export const parentSummaryKeys = [
  'parentSummary.title',
  'parentSummary.titleNoName',
  'parentSummary.studyDays',
  'parentSummary.noStudy',
  'parentSummary.done',
  'parentSummary.subjects',
  'parentSummary.listItem',
  'parentSummary.activities',
  'parentSummary.streak',
  'parentSummary.streakOne',
  'parentSummary.lessons',
  'parentSummary.assessments',
  'parentSummary.examTrial',
  'parentSummary.examTrialTomorrow',
  'parentSummary.examTrialToday',
  'parentSummary.examFinal',
  'parentSummary.examFinalTomorrow',
  'parentSummary.examFinalToday',
  'duration.hoursMinutes',
  'duration.hours',
  'duration.minutes',
] as const

export type ParentSummaryKey = (typeof parentSummaryKeys)[number]

export type Translate = (key: string, params?: Record<string, string | number>) => string

export interface ParentSummaryText {
  title: string
  lines: string[]
  // Title and lines in one block, ready for a message.
  text: string
}

const locales: Record<Language, string> = { en: 'en-ZA', af: 'af-ZA' }

// At most this many subjects are named, so the update stays short.
const maxSubjects = 3

function dayText(day: string, language: Language, withMonth: boolean): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(locales[language], {
    day: 'numeric',
    ...(withMonth ? { month: 'long' as const } : {}),
    timeZone: 'UTC',
  })
}

export function durationText(totalMinutes: number, t: Translate): string {
  const { hours, minutes } = hoursAndMinutes(totalMinutes)
  if (hours === 0) return t('duration.minutes', { minutes })
  if (minutes === 0) return t('duration.hours', { hours })
  return t('duration.hoursMinutes', { hours, minutes })
}

function examLine(exam: NonNullable<ParentSummaryInput['nextExam']>, t: Translate): string {
  const prefix = exam.kind === 'trial' ? 'parentSummary.examTrial' : 'parentSummary.examFinal'
  if (exam.days === 0) return t(`${prefix}Today`)
  if (exam.days === 1) return t(`${prefix}Tomorrow`)
  return t(prefix, { days: exam.days })
}

export function composeParentSummary(
  summary: ParentSummaryInput,
  language: Language,
  t: Translate,
): ParentSummaryText {
  const sameMonth = summary.weekStart.slice(0, 7) === summary.weekEnd.slice(0, 7)
  const range = {
    start: dayText(summary.weekStart, language, !sameMonth),
    end: dayText(summary.weekEnd, language, true),
  }
  const name = summary.firstName?.trim()
  const title = name
    ? t('parentSummary.title', { name, ...range })
    : t('parentSummary.titleNoName', range)

  const lines: string[] = []
  const days = summary.studyDays.filter(Boolean).length
  lines.push(
    days === 0 && summary.minutes === 0
      ? t('parentSummary.noStudy')
      : t('parentSummary.studyDays', { days, time: durationText(summary.minutes, t) }),
  )
  if (summary.tasksDone > 0 || summary.sessionsDone > 0) {
    lines.push(
      t('parentSummary.done', { tasks: summary.tasksDone, sessions: summary.sessionsDone }),
    )
  }

  const subjects = summary.subjects.filter((subject) => subject.minutes > 0).slice(0, maxSubjects)
  if (subjects.length > 0) {
    const list = subjects
      .map((subject) =>
        t('parentSummary.listItem', {
          item: subject.name[language],
          detail: durationText(subject.minutes, t),
        }),
      )
      .join(', ')
    lines.push(t('parentSummary.subjects', { list }))
  }

  const activities = summary.activities.filter(
    (activity) => isPlannerActivityKey(activity.key) && activity.count > 0,
  )
  if (activities.length > 0) {
    const list = activities
      .map((activity) =>
        t('parentSummary.listItem', { item: t(activity.key), detail: activity.count }),
      )
      .join(', ')
    lines.push(t('parentSummary.activities', { list }))
  }

  if (summary.currentStreak > 0) {
    lines.push(
      summary.currentStreak === 1
        ? t('parentSummary.streakOne')
        : t('parentSummary.streak', { days: summary.currentStreak }),
    )
  }
  if (summary.lessonsCompleted > 0) {
    lines.push(t('parentSummary.lessons', { count: summary.lessonsCompleted }))
  }
  if (summary.assessmentsCompleted > 0) {
    lines.push(t('parentSummary.assessments', { count: summary.assessmentsCompleted }))
  }
  if (summary.nextExam && summary.nextExam.days >= 0) {
    lines.push(examLine(summary.nextExam, t))
  }

  return { title, lines, text: [title, ...lines].join('\n') }
}
