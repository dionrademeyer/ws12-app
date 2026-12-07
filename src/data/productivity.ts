import type { Goal, GoalStatus, GoalType } from '../domain/goals'
import type { StudyBand } from '../domain/onboarding'
import type { PlannerSession } from '../domain/planner'
import type { StreakSummary } from './dashboard'

// Goals (Product Bible 3.7) and Planner sessions (3.8), as in docs/api-contract.md Sprint 4.

export interface GoalInput {
  type: GoalType
  subjectId: string | null
  title: string
  currentValue: number
  targetValue: number | null
  // YYYY-MM-DD, or null for no deadline.
  deadline: string | null
}

// Only the fields given are changed, so a quick progress update cannot touch the deadline.
export type GoalChanges = Partial<GoalInput> & { status?: GoalStatus }

export interface StudySession extends PlannerSession {
  // When the learner completed it, or null.
  completedAt: string | null
}

export interface StudySessionInput {
  subjectId: string | null
  activity: string
  // ISO 8601 with an offset, for example 2027-05-10T14:00:00+02:00.
  startsAt: string
  durationMinutes: number
  notes: string | null
}

// A completed session keeps everything but its notes, so an edit of one sends only the notes.
export type StudySessionChanges = Partial<StudySessionInput>

export interface SessionCompletion {
  sessionId: string
  status: StudySession['status']
  completedAt: string | null
  streak: Omit<StreakSummary, 'week'>
  // 3, 5, 7, 14, 30, 60 or 100 when this tick reached that streak, else null.
  milestone: number | null
  // Today's sessions that are not proposals, and the completed ones.
  sessionsToday: number
  sessionsDoneToday: number
}

export interface StarterSlot {
  startsAt: string
  durationMinutes: number
  activity: string
  subjectId: string | null
}

// From onboarding: study days 1 (Monday) to 7 (Sunday) and time bands.
export interface StudyPreferences {
  studyDays: number[]
  studyTimes: StudyBand[]
}

export interface GoalRepository {
  listGoals(): Promise<Goal[]>
  createGoal(input: GoalInput): Promise<Goal>
  updateGoal(goalId: string, changes: GoalChanges): Promise<Goal>
  deleteGoal(goalId: string): Promise<void>
}

export interface PlannerRepository {
  getStudyPreferences(): Promise<StudyPreferences>
  // Sessions whose South African day is from `from` to `to`, both included, proposals too.
  listSessions(from: string, to: string): Promise<StudySession[]>
  createSession(input: StudySessionInput): Promise<StudySession>
  updateSession(sessionId: string, changes: StudySessionChanges): Promise<StudySession>
  deleteSession(sessionId: string): Promise<void>
  // The only way to complete or uncomplete a session.
  completeSession(sessionId: string, completed: boolean): Promise<SessionCompletion>
  acceptProposal(sessionId: string): Promise<StudySession>
  rejectProposal(sessionId: string): Promise<void>
  // Replaces the starter plan proposals still waiting and returns the new ones.
  createStarterPlan(slots: StarterSlot[]): Promise<StudySession[]>
}
