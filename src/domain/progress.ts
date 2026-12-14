// Progress logic (Product Bible 3.9): a subject's percentage and whether it needs attention,
// overall study progress for the week, the weakest subject behind the screen's next action, and
// the numbers the charts and their screen reader summaries show.

import { daysBetween, subjectPercentage } from './nextWin'
import { nextWinConfig, type NextWinConfig } from './nextWinConfig'
import { isDay } from './saTime'

export interface SubjectMarks {
  subjectId: string
  targetMark: number | null
  currentMark: number | null
  // Newest first.
  recentMarks: number[]
}

export interface SubjectStanding {
  subjectId: string
  // Rounded to a whole number, or null when there is no mark at all ("Add a mark").
  percent: number | null
  // Where the percentage comes from: logged marks, the current mark from the profile, or none.
  source: 'marks' | 'current' | 'none'
  // How many logged marks the percentage is based on (0 for the current mark or none).
  basedOn: number
  targetMark: number | null
  // Points below the target, when both are known and the subject is below it.
  gap: number | null
  // At least attentionGapPoints below the target (proposed 10 points, Product Bible 3.9).
  needsAttention: boolean
}

export function subjectStanding(
  subject: SubjectMarks,
  config: NextWinConfig = nextWinConfig,
): SubjectStanding {
  const marks = subject.recentMarks.slice(0, config.recentMarksCount)
  const exact = subjectPercentage(subject, config)
  const source = marks.length > 0 ? 'marks' : exact === null ? 'none' : 'current'
  const gap =
    exact === null || subject.targetMark === null || exact >= subject.targetMark
      ? null
      : subject.targetMark - exact
  return {
    subjectId: subject.subjectId,
    percent: exact === null ? null : Math.round(exact),
    source,
    basedOn: marks.length,
    targetMark: subject.targetMark,
    gap: gap === null ? null : Math.round(gap * 10) / 10,
    needsAttention: gap !== null && gap >= config.attentionGapPoints,
  }
}

// The subject that needs attention most: the biggest gap to its target, then the lowest
// percentage, then the order given. Null when no subject needs attention.
export function weakestSubject(standings: SubjectStanding[]): SubjectStanding | null {
  const needy = standings
    .map((standing, index) => ({ standing, index }))
    .filter(({ standing }) => standing.needsAttention)
  needy.sort(
    (a, b) =>
      (b.standing.gap ?? 0) - (a.standing.gap ?? 0) ||
      (a.standing.percent ?? 0) - (b.standing.percent ?? 0) ||
      a.index - b.index,
  )
  return needy[0]?.standing ?? null
}

export interface WeekCounts {
  tasksPlanned: number
  tasksDone: number
}

// Overall study progress: tasks completed this week divided by tasks planned this week, as a
// whole percentage. Null when nothing is planned, so the screen says so instead of showing 0%.
export function overallProgress(week: WeekCounts): number | null {
  if (week.tasksPlanned <= 0) return null
  const done = Math.min(Math.max(week.tasksDone, 0), week.tasksPlanned)
  return Math.round((done / week.tasksPlanned) * 100)
}

// Minutes as whole hours and minutes, for "2 h 15 min".
export function hoursAndMinutes(total: number): { hours: number; minutes: number } {
  const safe = Math.max(0, Math.round(total))
  return { hours: Math.floor(safe / 60), minutes: safe % 60 }
}

export interface ChartDay {
  on: string
  minutes: number
}

export interface ChartSummary {
  total: number
  activeDays: number
  // The day with the most minutes (the earliest of equal days), or null with no study.
  best: ChartDay | null
  // The top of the bar scale: the most minutes in a day, at least 30 so a short day does not
  // fill the chart.
  scaleMax: number
}

export function chartSummary(days: ChartDay[]): ChartSummary {
  let best: ChartDay | null = null
  let total = 0
  let activeDays = 0
  for (const day of days) {
    if (!isDay(day.on)) continue
    const minutes = Math.max(0, day.minutes)
    total += minutes
    if (minutes > 0) activeDays += 1
    if (minutes > 0 && (best === null || minutes > best.minutes)) best = { on: day.on, minutes }
  }
  return { total, activeDays, best, scaleMax: Math.max(30, best?.minutes ?? 0) }
}

// A bar's height as a share of the scale, 0 to 100, with a small visible stub for any study.
export function barHeight(minutes: number, scaleMax: number): number {
  if (minutes <= 0 || scaleMax <= 0) return 0
  return Math.max(4, Math.min(100, Math.round((minutes / scaleMax) * 100)))
}

export type MarkField = 'subjectId' | 'mark' | 'recordedOn'

export const markErrorKeys = {
  subjectId: 'progress.mark.error.subject',
  mark: 'progress.mark.error.mark',
  recordedOn: 'progress.mark.error.date',
} as const

export interface MarkDraft {
  subjectId: string
  // As typed; a comma works as the decimal mark too.
  mark: string
  recordedOn: string
}

// The same rules as the server: one of the learner's subjects, a mark from 0 to 100 with at
// most two decimals, and a South African day from two years ago up to today.
export function validateMarkDraft(
  draft: MarkDraft,
  today: string,
  subjectIds: string[],
): { mark: number | null; errors: MarkField[] } {
  const errors: MarkField[] = []
  if (!subjectIds.includes(draft.subjectId)) errors.push('subjectId')
  const text = draft.mark.trim().replace(',', '.')
  const mark = /^\d{1,3}(\.\d{1,2})?$/.test(text) ? Number(text) : null
  if (mark === null || mark > 100) errors.push('mark')
  const age = isDay(draft.recordedOn) ? daysBetween(draft.recordedOn, today) : null
  if (age === null || age < 0 || age > 730) errors.push('recordedOn')
  return { mark: mark !== null && mark <= 100 ? mark : null, errors }
}
