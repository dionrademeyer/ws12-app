import { isMarkGoal, type Goal, type GoalField } from '../../domain/goals'

// "55,5" and "55.5" both mean 55.5. A blank field is null; text that is not a number is NaN,
// which validateGoalDraft reports as not valid.
export function parseNumber(text: string): number | null {
  const trimmed = text.trim().replace(',', '.')
  if (trimmed === '') return null
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN
}

export function numberText(value: number | null): string {
  return value === null ? '' : String(value)
}

export type GoalFieldErrors = Partial<Record<GoalField, string>>

// The keys behind the values line on a goal card.
export function valuesKey(goal: Pick<Goal, 'type' | 'targetValue'>) {
  const mark = isMarkGoal(goal.type)
  if (goal.targetValue === null)
    return mark ? 'goals.values.markNoTarget' : 'goals.values.countNoTarget'
  return mark ? 'goals.values.mark' : 'goals.values.count'
}
