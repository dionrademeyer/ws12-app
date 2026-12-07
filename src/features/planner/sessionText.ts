import { useCallback } from 'react'
import type { SubjectSummary } from '../../data/learner'
import {
  isPlannerActivityKey,
  plannerActivityKeys,
  type PlannerSession,
} from '../../domain/planner'
import { saClock } from '../../domain/saTime'
import { useI18n } from '../../i18n/useI18n'

export function sessionCheckboxId(sessionId: string): string {
  return `session-toggle-${sessionId}`
}

export function sessionDeleteId(sessionId: string): string {
  return `session-delete-${sessionId}`
}

export function endsAt(session: Pick<PlannerSession, 'startsAt' | 'durationMinutes'>): string {
  return new Date(Date.parse(session.startsAt) + session.durationMinutes * 60_000).toISOString()
}

// How a session reads on screen: its subject, its activity (translated when it is one of the
// suggested activities, else the learner's own words) and its time.
export function useSessionText(subjects: SubjectSummary[]) {
  const { t, language } = useI18n()

  const subjectName = useCallback(
    (subjectId: string | null) =>
      subjects.find((entry) => entry.id === subjectId)?.name[language] ?? null,
    [subjects, language],
  )

  const activityText = useCallback(
    (activity: string) => (isPlannerActivityKey(activity) ? t(activity) : activity),
    [t],
  )

  const label = useCallback(
    (session: Pick<PlannerSession, 'subjectId' | 'activity'>) =>
      t('planner.session.label', {
        subject: subjectName(session.subjectId) ?? t('planner.session.general'),
        activity: activityText(session.activity),
      }),
    [t, subjectName, activityText],
  )

  const timeRange = useCallback(
    (session: Pick<PlannerSession, 'startsAt' | 'durationMinutes'>) =>
      t('planner.session.time', {
        start: saClock(session.startsAt),
        end: saClock(endsAt(session)),
      }),
    [t],
  )

  // Text typed in the form that matches a suggested activity is saved as its key, so it shows
  // in the learner's language later.
  const activityToSave = useCallback(
    (text: string) => plannerActivityKeys.find((key) => t(key) === text.trim()) ?? text.trim(),
    [t],
  )

  return { subjectName, activityText, label, timeRange, activityToSave }
}
