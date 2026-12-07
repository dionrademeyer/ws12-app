// Planner logic (Product Bible 3.8): Today, Week and Month views, the next session to start,
// overlap checks and validation of the add or edit form. Times are read in South African time.

import { addDays, compareText, isClockTime, isDay, saDay, saTimestamp, weekStartOf } from './saTime'

export type SessionSource = 'learner' | 'template' | 'ai'
// proposed: a template or AI session waiting for the learner to accept or reject it. It is shown
// in its own list, never counted and never blocks time until the learner accepts it.
export type SessionStatus = 'proposed' | 'planned' | 'completed' | 'skipped'

export interface PlannerSession {
  id: string
  subjectId: string | null
  // Free text typed by the learner, or one of plannerActivityKeys for template and AI sessions.
  activity: string
  // ISO timestamp from study_sessions.starts_at.
  startsAt: string
  durationMinutes: number
  notes: string | null
  status: SessionStatus
  source: SessionSource
}

// Generic study activities for sessions the app suggests. They name a way of studying, never
// lesson content, so a suggested session cannot carry invented educational material.
export const plannerActivityKeys = [
  'planner.activity.revise',
  'planner.activity.practice',
  'planner.activity.summarise',
  'planner.activity.pastPaper',
] as const

export type PlannerActivityKey = (typeof plannerActivityKeys)[number]

export function isPlannerActivityKey(value: string): value is PlannerActivityKey {
  return (plannerActivityKeys as readonly string[]).includes(value)
}

export const sessionLimits = {
  minMinutes: 5,
  maxMinutes: 600,
  maxActivityLength: 200,
  maxNotesLength: 2000,
} as const

interface TimeSpan {
  startsAt: string
  durationMinutes: number
}

function spanOf(span: TimeSpan): [number, number] {
  const start = Date.parse(span.startsAt)
  return [start, start + span.durationMinutes * 60_000]
}

// Sessions that only touch (one ends at 10:00, the next starts at 10:00) do not overlap.
export function spansOverlap(a: TimeSpan, b: TimeSpan): boolean {
  const [aStart, aEnd] = spanOf(a)
  const [bStart, bEnd] = spanOf(b)
  return aStart < bEnd && bStart < aEnd
}

export function isProposal(session: Pick<PlannerSession, 'status'>): boolean {
  return session.status === 'proposed'
}

// Planned and completed sessions hold their time. A skipped session no longer does, and a
// proposal does not yet, so neither blocks another session or hides a proposal.
export function occupiesTime(session: Pick<PlannerSession, 'status'>): boolean {
  return session.status === 'planned' || session.status === 'completed'
}

// Sessions that count toward "done today" and the month dots: planned and completed only.
export function countedSessions(sessions: readonly PlannerSession[]): PlannerSession[] {
  return sessions.filter(occupiesTime)
}

function byStart(a: PlannerSession, b: PlannerSession): number {
  return Date.parse(a.startsAt) - Date.parse(b.startsAt) || compareText(a.id, b.id)
}

export function sortSessions<T extends PlannerSession>(sessions: readonly T[]): T[] {
  return [...sessions].sort(byStart)
}

// Existing sessions that a new or edited session would overlap. Pass the edited session's id
// so it is not compared with its own saved copy.
export function findOverlaps<T extends PlannerSession>(
  span: TimeSpan & { id?: string },
  sessions: readonly T[],
): T[] {
  return sortSessions(
    sessions.filter(
      (session) => session.id !== span.id && occupiesTime(session) && spansOverlap(span, session),
    ),
  )
}

export function sessionsOnDay<T extends PlannerSession>(sessions: readonly T[], day: string): T[] {
  return sortSessions(sessions.filter((session) => saDay(session.startsAt) === day))
}

export function todaySessions<T extends PlannerSession>(sessions: readonly T[], now: Date): T[] {
  return sessionsOnDay(sessions, saDay(now))
}

export interface PlannerDay<T extends PlannerSession = PlannerSession> {
  day: string
  // 1 is Monday and 7 is Sunday.
  weekday: number
  sessions: T[]
}

export interface PlannerWeek<T extends PlannerSession = PlannerSession> {
  weekStart: string
  days: PlannerDay<T>[]
}

// The Monday to Sunday week that holds `day`, with every day present even when it is empty.
export function weekView<T extends PlannerSession>(
  sessions: readonly T[],
  day: string,
): PlannerWeek<T> {
  const weekStart = weekStartOf(day)
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(weekStart, index)
    return { day: date, weekday: index + 1, sessions: [] as T[] }
  })
  for (const session of sortSessions(sessions)) {
    const index = days.findIndex((entry) => entry.day === saDay(session.startsAt))
    days[index]?.sessions.push(session)
  }
  return { weekStart, days }
}

export interface MonthCell {
  day: string
  inMonth: boolean
  isToday: boolean
  // Sessions that still count: planned and completed. Skipped ones and proposals waiting for the
  // learner are counted on their own.
  total: number
  completed: number
  skipped: number
  proposed: number
  allDone: boolean
}

export interface MonthGrid {
  // YYYY-MM
  month: string
  // Whole weeks, Monday first, padded with days from the months either side.
  weeks: MonthCell[][]
}

const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/

export function monthGrid(
  sessions: readonly PlannerSession[],
  month: string,
  today: string,
): MonthGrid {
  const found = monthPattern.exec(month)
  if (!found) throw new RangeError(`not a month: ${month}`)
  const first = `${month}-01`
  // Day 0 of the following month is the last day of this one.
  const last = new Date(Date.UTC(Number(found[1]), Number(found[2]), 0)).toISOString().slice(0, 10)
  const gridStart = weekStartOf(first)
  const gridEnd = addDays(weekStartOf(last), 6)

  const none = { total: 0, completed: 0, skipped: 0, proposed: 0 }
  const counts = new Map<string, typeof none>()
  for (const session of sessions) {
    const day = saDay(session.startsAt)
    const entry = counts.get(day) ?? { ...none }
    if (session.status === 'skipped') entry.skipped += 1
    else if (session.status === 'proposed') entry.proposed += 1
    else entry.total += 1
    if (session.status === 'completed') entry.completed += 1
    counts.set(day, entry)
  }

  const weeks: MonthCell[][] = []
  for (let day = gridStart; day <= gridEnd; day = addDays(day, 1)) {
    if (weeks.length === 0 || weeks[weeks.length - 1]?.length === 7) weeks.push([])
    const { total, completed, skipped, proposed } = counts.get(day) ?? none
    weeks[weeks.length - 1]?.push({
      day,
      inMonth: day.startsWith(month),
      isToday: day === today,
      total,
      completed,
      skipped,
      proposed,
      allDone: total > 0 && completed === total,
    })
  }
  return { month, weeks }
}

export interface NextSession<T extends PlannerSession = PlannerSession> {
  session: T
  // in_progress: it has started and not yet ended. upcoming: it starts later.
  state: 'in_progress' | 'upcoming'
}

// The session behind "Start the next session": the earliest planned session that has not ended.
// Proposals are left out until the learner accepts them.
export function nextSession<T extends PlannerSession>(
  sessions: readonly T[],
  now: Date,
): NextSession<T> | null {
  const time = now.getTime()
  const open = sortSessions(sessions).filter(
    (session) => session.status === 'planned' && spanOf(session)[1] > time,
  )
  const session = open[0]
  if (!session) return null
  return { session, state: Date.parse(session.startsAt) <= time ? 'in_progress' : 'upcoming' }
}

export const sessionErrorKeys = [
  'planner.error.activityRequired',
  'planner.error.activityTooLong',
  'planner.error.dayRequired',
  'planner.error.startTimeRequired',
  'planner.error.startTimeInvalid',
  'planner.error.durationOutOfRange',
  'planner.error.notesTooLong',
] as const

export type SessionErrorKey = (typeof sessionErrorKeys)[number]

export type SessionField = 'activity' | 'day' | 'startTime' | 'durationMinutes' | 'notes'

export interface SessionDraft {
  // Set when editing, so the session is not reported as overlapping itself.
  id?: string
  subjectId: string | null
  activity: string
  // South African calendar day, YYYY-MM-DD.
  day: string
  // South African clock time, HH:MM.
  startTime: string
  durationMinutes: number | null
  notes: string
}

export interface SessionDraftCheck {
  valid: boolean
  errors: { field: SessionField; key: SessionErrorKey }[]
  // The ISO start time to save, once the day and time are valid.
  startsAt: string | null
  // Sessions this one would overlap. A warning for the learner, not a blocking error.
  overlaps: PlannerSession[]
}

export function validateSessionDraft(
  draft: SessionDraft,
  existing: readonly PlannerSession[] = [],
): SessionDraftCheck {
  const errors: SessionDraftCheck['errors'] = []
  const activity = draft.activity.trim()
  if (activity.length === 0)
    errors.push({ field: 'activity', key: 'planner.error.activityRequired' })
  else if (activity.length > sessionLimits.maxActivityLength)
    errors.push({ field: 'activity', key: 'planner.error.activityTooLong' })

  const day = draft.day.trim()
  if (!isDay(day)) errors.push({ field: 'day', key: 'planner.error.dayRequired' })

  const time = draft.startTime.trim()
  if (time.length === 0) errors.push({ field: 'startTime', key: 'planner.error.startTimeRequired' })
  else if (!isClockTime(time))
    errors.push({ field: 'startTime', key: 'planner.error.startTimeInvalid' })

  const minutes = draft.durationMinutes
  if (
    minutes === null ||
    !Number.isInteger(minutes) ||
    minutes < sessionLimits.minMinutes ||
    minutes > sessionLimits.maxMinutes
  )
    errors.push({ field: 'durationMinutes', key: 'planner.error.durationOutOfRange' })

  if (draft.notes.trim().length > sessionLimits.maxNotesLength)
    errors.push({ field: 'notes', key: 'planner.error.notesTooLong' })

  const startsAt = isDay(day) && isClockTime(time) ? saTimestamp(day, time) : null
  const overlaps =
    startsAt !== null && minutes !== null && errors.length === 0
      ? findOverlaps({ id: draft.id, startsAt, durationMinutes: minutes }, existing)
      : []
  return { valid: errors.length === 0, errors, startsAt, overlaps }
}
