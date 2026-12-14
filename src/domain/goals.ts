// Goals logic (Product Bible 3.7): progress, form validation, grouping by type and the goal
// behind the screen's next action. Deadlines are South African calendar days.

import { daysBetween } from './nextWin'
import { compareText, isDay } from './saTime'

export const goalTypes = ['academic', 'subject', 'study', 'exam', 'personal'] as const
export type GoalType = (typeof goalTypes)[number]

export type GoalStatus = 'active' | 'completed' | 'archived'

// Goal types whose values are marks, so they must lie between 0 and 100.
export const markGoalTypes: readonly GoalType[] = ['academic', 'subject', 'exam']

export function isMarkGoal(type: GoalType): boolean {
  return markGoalTypes.includes(type)
}

export interface Goal {
  id: string
  type: GoalType
  subjectId: string | null
  title: string
  currentValue: number
  // Null for a goal saved without a target, such as the one from onboarding.
  targetValue: number | null
  // YYYY-MM-DD, or null when the goal has no deadline.
  deadline: string | null
  status: GoalStatus
  // The South African day the goal was set, YYYY-MM-DD, used by Your Next Win to see whether
  // the goal is behind schedule. Missing on goals that have not been saved yet.
  createdOn?: string
}

export interface GoalProgress {
  // 0 to 100, or null when there is no target to measure against.
  percent: number | null
  // The target is below the current value, which the form asks the learner to confirm.
  lowerTargetWarning: boolean
}

// How far the current value has come toward the target, as a whole percentage. A target at or
// below the current value counts as reached.
export function goalProgress(goal: Pick<Goal, 'currentValue' | 'targetValue'>): GoalProgress {
  const { currentValue: current, targetValue: target } = goal
  if (target === null || !Number.isFinite(target) || !Number.isFinite(current)) {
    return { percent: null, lowerTargetWarning: false }
  }
  const lowerTargetWarning = target < current
  if (target <= current) return { percent: 100, lowerTargetWarning }
  const percent = target <= 0 ? 100 : Math.round((current / target) * 100)
  return { percent: Math.min(100, Math.max(0, percent)), lowerTargetWarning }
}

export const goalErrorKeys = [
  'goals.error.titleRequired',
  'goals.error.titleTooLong',
  'goals.error.subjectRequired',
  'goals.error.currentInvalid',
  'goals.error.currentOutOfRange',
  'goals.error.targetInvalid',
  'goals.error.targetOutOfRange',
  'goals.error.deadlineInvalid',
  'goals.error.deadlinePast',
] as const

export type GoalErrorKey = (typeof goalErrorKeys)[number]

export type GoalField = 'title' | 'subjectId' | 'currentValue' | 'targetValue' | 'deadline'

export const goalLimits = { maxTitleLength: 200, minMark: 0, maxMark: 100 } as const

export interface GoalDraft {
  type: GoalType
  subjectId: string | null
  title: string
  // Null when the field is left blank.
  currentValue: number | null
  targetValue: number | null
  // YYYY-MM-DD, or an empty string for no deadline.
  deadline: string
}

export interface GoalDraftCheck {
  valid: boolean
  errors: { field: GoalField; key: GoalErrorKey }[]
  lowerTargetWarning: boolean
}

function checkValue(
  value: number | null,
  markGoal: boolean,
  invalid: GoalErrorKey,
  outOfRange: GoalErrorKey,
): GoalErrorKey | null {
  if (value === null) return null
  if (!Number.isFinite(value)) return invalid
  if (markGoal && (value < goalLimits.minMark || value > goalLimits.maxMark)) return outOfRange
  return value < 0 ? invalid : null
}

// `today` is the South African calendar day, for example localClock(new Date()).today.
export function validateGoalDraft(draft: GoalDraft, today: string): GoalDraftCheck {
  const errors: GoalDraftCheck['errors'] = []
  const title = draft.title.trim()
  if (title.length === 0) errors.push({ field: 'title', key: 'goals.error.titleRequired' })
  else if (title.length > goalLimits.maxTitleLength)
    errors.push({ field: 'title', key: 'goals.error.titleTooLong' })

  if (draft.type === 'subject' && !draft.subjectId)
    errors.push({ field: 'subjectId', key: 'goals.error.subjectRequired' })

  const markGoal = isMarkGoal(draft.type)
  const current = checkValue(
    draft.currentValue,
    markGoal,
    'goals.error.currentInvalid',
    'goals.error.currentOutOfRange',
  )
  if (current) errors.push({ field: 'currentValue', key: current })
  const target = checkValue(
    draft.targetValue,
    markGoal,
    'goals.error.targetInvalid',
    'goals.error.targetOutOfRange',
  )
  if (target) errors.push({ field: 'targetValue', key: target })

  const deadline = draft.deadline.trim()
  if (deadline.length > 0) {
    if (!isDay(deadline)) errors.push({ field: 'deadline', key: 'goals.error.deadlineInvalid' })
    else if ((daysBetween(today, deadline) ?? 0) < 0)
      errors.push({ field: 'deadline', key: 'goals.error.deadlinePast' })
  }

  const lowerTargetWarning =
    draft.currentValue !== null &&
    draft.targetValue !== null &&
    current === null &&
    target === null &&
    draft.targetValue < draft.currentValue
  return { valid: errors.length === 0, errors, lowerTargetWarning }
}

function byDeadline(a: Goal, b: Goal): number {
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1
    if (b.deadline === null) return -1
  }
  return compareText(a.deadline ?? '', b.deadline ?? '') || compareText(a.id, b.id)
}

export interface GoalGroup {
  type: GoalType
  goals: Goal[]
}

// Goal cards grouped in Product Bible order, nearest deadline first. Empty groups are left out.
export function groupGoalsByType(goals: readonly Goal[]): GoalGroup[] {
  return goalTypes.flatMap((type) => {
    const inGroup = goals.filter((goal) => goal.type === type).sort(byDeadline)
    return inGroup.length > 0 ? [{ type, goals: inGroup }] : []
  })
}

export interface ClosestGoal {
  goal: Goal
  daysLeft: number
}

// The goal behind the screen's next action: the active, unfinished goal with the nearest
// deadline that has not passed. Goals without a deadline or already past it are not chosen.
export function closestDeadlineGoal(goals: readonly Goal[], today: string): ClosestGoal | null {
  const open = goals.flatMap((goal) => {
    if (goal.status !== 'active' || goal.deadline === null) return []
    if (goalProgress(goal).percent === 100) return []
    const daysLeft = daysBetween(today, goal.deadline)
    return daysLeft !== null && daysLeft >= 0 ? [{ goal, daysLeft }] : []
  })
  open.sort((a, b) => a.daysLeft - b.daysLeft || compareText(a.goal.id, b.goal.id))
  return open[0] ?? null
}
