import type { StarterSlot, StudyPreferences } from '../../data/productivity'
import type { PlannerSession } from '../../domain/planner'
import { addDays, saDay, weekStartOf } from '../../domain/saTime'
import {
  buildStarterPlan,
  type StarterPlanEmptyReason,
  type StarterPlanSubject,
} from '../../domain/starterPlan'

// A session must still be in the future when the server checks it.
const leadMinutes = 5

export interface StarterWeek {
  slots: StarterSlot[]
  emptyReason: StarterPlanEmptyReason | null
}

// The seven days from today: what is left of this week and the start of next week, built with
// buildStarterPlan around the sessions the learner already has.
export function starterWeek(
  preferences: StudyPreferences,
  subjects: readonly StarterPlanSubject[],
  now: Date,
  existing: readonly PlannerSession[],
): StarterWeek {
  const today = saDay(now)
  const notBefore = new Date(now.getTime() + leadMinutes * 60_000)
  const thisWeek = buildStarterPlan(preferences, subjects, today, { notBefore, existing })
  const nextWeek = buildStarterPlan(preferences, subjects, addDays(weekStartOf(today), 7), {
    notBefore,
    existing,
  })
  const end = addDays(today, 7)
  const slots = [...thisWeek.sessions, ...nextWeek.sessions]
    .filter((proposal) => saDay(proposal.startsAt) < end)
    .map((proposal) => ({
      startsAt: proposal.startsAt,
      durationMinutes: proposal.durationMinutes,
      activity: proposal.activity,
      subjectId: proposal.subjectId,
    }))
  if (slots.length > 0) return { slots, emptyReason: null }
  return { slots, emptyReason: thisWeek.emptyReason ?? nextWeek.emptyReason ?? 'no_free_time' }
}
