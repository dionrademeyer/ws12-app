import { AppError } from '../data/errors'
import type { LearnerProfile } from '../data/learner'
import type {
  GoalChanges,
  GoalRepository,
  PlannerRepository,
  StudySession,
  StudySessionChanges,
} from '../data/productivity'
import { goalTypes, isMarkGoal, type Goal } from '../domain/goals'
import { daysBetween, localClock } from '../domain/nextWin'
import { sessionLimits } from '../domain/planner'
import { compareText, isDay, saDay } from '../domain/saTime'
import type { DemoStreak } from './demoStreak'
import { addDays, demoGoals, demoSessions, demoStudyPreferences } from './thabo'

const maxRangeDays = 92
const maxStarterSlots = 28
const starterPlanDaysAhead = 27

function byStart(a: StudySession, b: StudySession): number {
  return Date.parse(a.startsAt) - Date.parse(b.startsAt) || compareText(a.id, b.id)
}

// Goals and Planner for the demo learner, in memory only. The checks follow the server's rules
// (supabase/migrations/20261207000100_productivity.sql) so the demo answers like a real account.
export function createDemoProductivity(
  now: () => Date,
  streak: DemoStreak,
  profile: () => LearnerProfile,
): GoalRepository & PlannerRepository {
  const today = () => localClock(now()).today
  const openedOn = today()
  let goals: Goal[] = demoGoals(openedOn)
  let sessions: StudySession[] = demoSessions(openedOn)
  let goalCount = goals.length
  let sessionCount = sessions.length

  const isOwnSubject = (subjectId: string | null) =>
    subjectId === null || profile().subjects.some((subject) => subject.id === subjectId)

  function findGoal(goalId: string): Goal {
    const goal = goals.find((entry) => entry.id === goalId)
    if (!goal) throw new AppError('not_found')
    return goal
  }

  function findSession(sessionId: string): StudySession {
    const session = sessions.find((entry) => entry.id === sessionId)
    if (!session) throw new AppError('not_found')
    return session
  }

  function checkGoal(goal: Goal, before: Goal | null): Goal {
    const title = goal.title.trim()
    const limit = isMarkGoal(goal.type) ? 100 : 1_000_000
    const inRange = (value: number | null) =>
      value === null || (Number.isFinite(value) && value >= 0 && value <= limit)
    const deadlineChanged = before === null || before.deadline !== goal.deadline
    if (
      title.length === 0 ||
      title.length > 200 ||
      !goalTypes.includes(goal.type) ||
      !inRange(goal.currentValue) ||
      !inRange(goal.targetValue) ||
      (goal.type === 'subject' && !goal.subjectId) ||
      (goal.subjectId !== before?.subjectId && !isOwnSubject(goal.subjectId)) ||
      (goal.deadline !== null && !isDay(goal.deadline)) ||
      (goal.deadline !== null && deadlineChanged && (daysBetween(today(), goal.deadline) ?? -1) < 0)
    ) {
      throw new AppError('invalid_input')
    }
    return { ...goal, title }
  }

  function checkSession(session: StudySession, subjectChanged: boolean): StudySession {
    const activity = session.activity.trim()
    const notes = session.notes?.trim() || null
    if (
      activity.length === 0 ||
      activity.length > sessionLimits.maxActivityLength ||
      (notes?.length ?? 0) > sessionLimits.maxNotesLength ||
      Number.isNaN(Date.parse(session.startsAt)) ||
      !Number.isInteger(session.durationMinutes) ||
      session.durationMinutes < sessionLimits.minMinutes ||
      session.durationMinutes > sessionLimits.maxMinutes ||
      (subjectChanged && !isOwnSubject(session.subjectId))
    ) {
      throw new AppError('invalid_input')
    }
    return { ...session, activity, notes }
  }

  function counts() {
    const day = today()
    const counted = sessions.filter(
      (session) => saDay(session.startsAt) === day && session.status !== 'proposed',
    )
    return {
      sessionsToday: counted.length,
      sessionsDoneToday: counted.filter((session) => session.status === 'completed').length,
    }
  }

  function applyChanges(session: StudySession, changes: StudySessionChanges): StudySession {
    const next = { ...session }
    if (changes.subjectId !== undefined) next.subjectId = changes.subjectId
    if (changes.activity !== undefined) next.activity = changes.activity
    if (changes.startsAt !== undefined) next.startsAt = changes.startsAt
    if (changes.durationMinutes !== undefined) next.durationMinutes = changes.durationMinutes
    if (changes.notes !== undefined) next.notes = changes.notes
    return next
  }

  return {
    listGoals: async () => structuredClone(goals),

    async createGoal(input) {
      goalCount += 1
      const goal = checkGoal({ id: `demo-goal-${goalCount}`, status: 'active', ...input }, null)
      goals = [...goals, goal]
      return structuredClone(goal)
    },

    async updateGoal(goalId, changes: GoalChanges) {
      const before = findGoal(goalId)
      const goal = checkGoal({ ...before, ...changes }, before)
      goals = goals.map((entry) => (entry.id === goalId ? goal : entry))
      return structuredClone(goal)
    },

    async deleteGoal(goalId) {
      findGoal(goalId)
      goals = goals.filter((goal) => goal.id !== goalId)
    },

    getStudyPreferences: async () => structuredClone(demoStudyPreferences),

    async listSessions(from, to) {
      const span = isDay(from) && isDay(to) ? daysBetween(from, to) : null
      if (span === null || span < 0 || span >= maxRangeDays) throw new AppError('invalid_input')
      return structuredClone(
        sessions
          .filter((session) => {
            const day = saDay(session.startsAt)
            return day >= from && day <= to
          })
          .sort(byStart),
      )
    },

    async createSession(input) {
      sessionCount += 1
      const session = checkSession(
        {
          id: `demo-session-${sessionCount}`,
          status: 'planned',
          source: 'learner',
          completedAt: null,
          ...input,
        },
        true,
      )
      sessions = [...sessions, session]
      return structuredClone(session)
    },

    async updateSession(sessionId, changes) {
      const before = findSession(sessionId)
      const changed = applyChanges(before, changes)
      const moved =
        changed.subjectId !== before.subjectId ||
        changed.activity.trim() !== before.activity ||
        Date.parse(changed.startsAt) !== Date.parse(before.startsAt) ||
        changed.durationMinutes !== before.durationMinutes
      if (before.status === 'completed' && moved) throw new AppError('not_allowed')
      const session = checkSession(changed, changed.subjectId !== before.subjectId)
      sessions = sessions.map((entry) => (entry.id === sessionId ? session : entry))
      return structuredClone(session)
    },

    async deleteSession(sessionId) {
      findSession(sessionId)
      sessions = sessions.filter((session) => session.id !== sessionId)
    },

    async completeSession(sessionId, completed) {
      const session = findSession(sessionId)
      if (session.status === 'proposed') throw new AppError('not_allowed')
      let milestone: number | null = null
      if (completed && session.status !== 'completed') {
        if (saDay(session.startsAt) > today()) throw new AppError('not_allowed')
        milestone = streak.record(`session:${sessionId}`)
        session.status = 'completed'
        session.completedAt = now().toISOString()
      } else if (!completed && session.status === 'completed') {
        streak.remove(`session:${sessionId}`)
        session.status = 'planned'
        session.completedAt = null
      }
      const { current, longest, lastActiveOn } = streak.summary()
      return {
        sessionId,
        status: session.status,
        completedAt: session.completedAt,
        streak: { current, longest, lastActiveOn },
        milestone,
        ...counts(),
      }
    },

    async acceptProposal(sessionId) {
      const session = findSession(sessionId)
      if (session.source === 'learner') throw new AppError('not_allowed')
      if (session.status === 'proposed') session.status = 'planned'
      return structuredClone(session)
    },

    async rejectProposal(sessionId) {
      const session = findSession(sessionId)
      if (session.status !== 'proposed') throw new AppError('not_allowed')
      sessions = sessions.filter((entry) => entry.id !== sessionId)
    },

    async createStarterPlan(slots) {
      const day = today()
      const latest = addDays(day, starterPlanDaysAhead)
      if (slots.length < 1 || slots.length > maxStarterSlots) throw new AppError('invalid_input')
      const created = slots.map((slot, index) => {
        const time = Date.parse(slot.startsAt)
        if (Number.isNaN(time) || time < now().getTime() || saDay(slot.startsAt) > latest) {
          throw new AppError('invalid_input')
        }
        return checkSession(
          {
            id: `demo-session-${sessionCount + index + 1}`,
            subjectId: slot.subjectId,
            activity: slot.activity,
            startsAt: slot.startsAt,
            durationMinutes: slot.durationMinutes,
            notes: null,
            status: 'proposed',
            source: 'template',
            completedAt: null,
          },
          true,
        )
      })
      sessionCount += created.length
      sessions = [
        ...sessions.filter(
          (session) => !(session.source === 'template' && session.status === 'proposed'),
        ),
        ...created,
      ]
      return structuredClone(created.sort(byStart))
    },
  }
}
