// The starter plan offered on an empty Planner (Product Bible 3.8): a week of proposed sessions
// built from the onboarding study days and time bands and the learner's subjects. Every session
// is a proposal with source 'template' and a generic activity, which the learner accepts or not.

import { studyDays, type StudyBand, type StudyDay } from './onboarding'
import {
  occupiesTime,
  plannerActivityKeys,
  spansOverlap,
  type PlannerActivityKey,
  type PlannerSession,
} from './planner'
import {
  addDays,
  clockText,
  isDay,
  isoWeekday,
  minutesOfDay,
  saTimestamp,
  weekStartOf,
} from './saTime'
import type { SessionProposal } from './sessionProposals'

export interface StarterPlanPreferences {
  // Onboarding codes (mon to sun) or learner_preferences numbers (1 is Monday, 7 is Sunday).
  studyDays: readonly (StudyDay | number)[]
  studyTimes: readonly StudyBand[]
}

export interface StarterPlanSubject {
  id: string
}

export interface StarterPlanOptions {
  // Sessions starting before this moment are left out, so a plan made on Wednesday starts then.
  notBefore?: Date
  // Sessions already in the Planner; proposals that overlap them are left out.
  existing?: readonly PlannerSession[]
  maxSessionsPerDay?: number
}

// Where the first session in each band starts, and when the band ends (Product Bible 3.4).
// Morning starts at 08:00 rather than 06:00 and afternoon at 14:00, after the school day.
export const bandWindows: Record<StudyBand, { firstStart: string; end: string }> = {
  morning: { firstStart: '08:00', end: '12:00' },
  afternoon: { firstStart: '14:00', end: '17:00' },
  evening: { firstStart: '18:00', end: '21:00' },
  late: { firstStart: '21:00', end: '23:30' },
}

const bandOrder: readonly StudyBand[] = ['morning', 'afternoon', 'evening', 'late']

// A past paper needs a longer sitting; the other activities fit in 45 minutes.
export const activityMinutes: Record<PlannerActivityKey, number> = {
  'planner.activity.revise': 45,
  'planner.activity.practice': 45,
  'planner.activity.summarise': 45,
  'planner.activity.pastPaper': 60,
}

const longestMinutes = Math.max(...Object.values(activityMinutes))
// Each slot leaves room for the longest session and a 15 minute break.
const slotStepMinutes = longestMinutes + 15
const defaultMaxSessionsPerDay = 2

export const starterPlanEmptyReasons = [
  'no_study_days',
  'no_study_times',
  'no_subjects',
  'no_free_time',
] as const

export type StarterPlanEmptyReason = (typeof starterPlanEmptyReasons)[number]

export const starterPlanEmptyKeys: Record<StarterPlanEmptyReason, string> = {
  no_study_days: 'planner.starter.empty.noStudyDays',
  no_study_times: 'planner.starter.empty.noStudyTimes',
  no_subjects: 'planner.starter.empty.noSubjects',
  no_free_time: 'planner.starter.empty.noFreeTime',
}

export interface StarterPlan {
  weekStart: string
  sessions: SessionProposal[]
  // Null when there are sessions; otherwise why the plan is empty, for the UI message.
  emptyReason: StarterPlanEmptyReason | null
}

function weekdayNumbers(days: readonly (StudyDay | number)[]): Set<number> {
  const numbers = new Set<number>()
  for (const day of days) {
    const number = typeof day === 'number' ? day : studyDays.indexOf(day) + 1
    if (Number.isInteger(number) && number >= 1 && number <= 7) numbers.add(number)
  }
  return numbers
}

// Slot start times per band, in minutes after midnight, that fit inside the band.
function bandSlots(band: StudyBand): number[] {
  const window = bandWindows[band]
  const start = minutesOfDay(window.firstStart) ?? 0
  const end = minutesOfDay(window.end) ?? 0
  const slots: number[] = []
  for (let slot = start; slot + longestMinutes <= end; slot += slotStepMinutes) slots.push(slot)
  return slots
}

// Spreads a day's sessions over the chosen bands: the first slot of each band, then the second.
function daySlots(bands: readonly StudyBand[]): number[] {
  const perBand = bands.map(bandSlots)
  const deepest = Math.max(0, ...perBand.map((slots) => slots.length))
  const order: number[] = []
  for (let depth = 0; depth < deepest; depth += 1) {
    for (const slots of perBand) {
      const slot = slots[depth]
      if (slot !== undefined) order.push(slot)
    }
  }
  return order
}

export function buildStarterPlan(
  preferences: StarterPlanPreferences,
  subjects: readonly StarterPlanSubject[],
  weekStart: string,
  options: StarterPlanOptions = {},
): StarterPlan {
  if (!isDay(weekStart)) throw new RangeError(`not a calendar day: ${weekStart}`)
  const monday = weekStartOf(weekStart)
  const empty = (emptyReason: StarterPlanEmptyReason): StarterPlan => ({
    weekStart: monday,
    sessions: [],
    emptyReason,
  })

  const days = weekdayNumbers(preferences.studyDays)
  if (days.size === 0) return empty('no_study_days')
  const bands = bandOrder.filter((band) => preferences.studyTimes.includes(band))
  if (bands.length === 0) return empty('no_study_times')
  const subjectIds = [...new Set(subjects.map((subject) => subject.id))]
  if (subjectIds.length === 0) return empty('no_subjects')

  const cap = Math.max(1, Math.floor(options.maxSessionsPerDay ?? defaultMaxSessionsPerDay))
  const notBefore = options.notBefore?.getTime() ?? -Infinity
  const taken = (options.existing ?? []).filter(occupiesTime)
  const slotOrder = daySlots(bands)
  const timesUsed = new Map<string, number>()
  const sessions: SessionProposal[] = []
  let turn = 0

  for (let index = 0; index < 7; index += 1) {
    const day = addDays(monday, index)
    if (!days.has(isoWeekday(day))) continue
    // A slot is free when the longest session would fit without touching an existing one.
    const candidates = slotOrder.filter((slot) => {
      const span = { startsAt: saTimestamp(day, clockText(slot)), durationMinutes: longestMinutes }
      return (
        Date.parse(span.startsAt) >= notBefore &&
        !taken.some((session) => spansOverlap(span, session))
      )
    })
    const chosen = candidates.slice(0, cap).sort((a, b) => a - b)
    for (const slot of chosen) {
      // Subjects take turns across the whole week, so each gets a fair share of sessions.
      const subjectId = subjectIds[turn % subjectIds.length] as string
      turn += 1
      // Each subject moves through the activities in order: revise, practice, summarise, past paper.
      const count = timesUsed.get(subjectId) ?? 0
      timesUsed.set(subjectId, count + 1)
      const activity = plannerActivityKeys[count % plannerActivityKeys.length] as PlannerActivityKey
      const startsAt = saTimestamp(day, clockText(slot))
      sessions.push({
        key: `template:${startsAt}`,
        source: 'template',
        subjectId,
        activity,
        startsAt,
        durationMinutes: activityMinutes[activity],
      })
    }
  }

  if (sessions.length === 0) return empty('no_free_time')
  return { weekStart: monday, sessions, emptyReason: null }
}
