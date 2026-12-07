import { describe, expect, it } from 'vitest'
import {
  closestDeadlineGoal,
  goalErrorKeys,
  goalProgress,
  groupGoalsByType,
  validateGoalDraft,
  type Goal,
  type GoalDraft,
} from './goals'

const today = '2027-05-10'

function goal(id: string, changes: Partial<Goal> = {}): Goal {
  return {
    id,
    type: 'subject',
    subjectId: 'subject-math',
    title: 'Improve Mathematics from 55% to 70%',
    currentValue: 55,
    targetValue: 70,
    deadline: '2027-06-30',
    status: 'active',
    ...changes,
  }
}

describe('goalProgress', () => {
  it('measures the current value toward the target', () => {
    expect(goalProgress({ currentValue: 55, targetValue: 70 })).toEqual({
      percent: 79,
      lowerTargetWarning: false,
    })
    expect(goalProgress({ currentValue: 0, targetValue: 10 })).toEqual({
      percent: 0,
      lowerTargetWarning: false,
    })
  })

  it('counts a target equal to the current value as reached, with no warning', () => {
    expect(goalProgress({ currentValue: 70, targetValue: 70 })).toEqual({
      percent: 100,
      lowerTargetWarning: false,
    })
    expect(goalProgress({ currentValue: 0, targetValue: 0 })).toEqual({
      percent: 100,
      lowerTargetWarning: false,
    })
  })

  it('flags a target below the current value and clamps to 100', () => {
    expect(goalProgress({ currentValue: 80, targetValue: 70 })).toEqual({
      percent: 100,
      lowerTargetWarning: true,
    })
  })

  it('clamps a negative current value to 0', () => {
    expect(goalProgress({ currentValue: -5, targetValue: 20 }).percent).toBe(0)
  })

  it('has no percentage without a target', () => {
    expect(goalProgress({ currentValue: 0, targetValue: null })).toEqual({
      percent: null,
      lowerTargetWarning: false,
    })
  })
})

describe('validateGoalDraft', () => {
  const draft: GoalDraft = {
    type: 'subject',
    subjectId: 'subject-math',
    title: 'Improve Mathematics from 55% to 70%',
    currentValue: 55,
    targetValue: 70,
    deadline: '2027-06-30',
  }

  it('accepts a complete subject goal', () => {
    expect(validateGoalDraft(draft, today)).toEqual({
      valid: true,
      errors: [],
      lowerTargetWarning: false,
    })
  })

  it('accepts a deadline of today and a goal with no deadline or target', () => {
    expect(validateGoalDraft({ ...draft, deadline: today }, today).valid).toBe(true)
    expect(
      validateGoalDraft({ ...draft, type: 'personal', deadline: '', targetValue: null }, today)
        .valid,
    ).toBe(true)
  })

  it('blocks an empty title, a missing subject and a past deadline', () => {
    const check = validateGoalDraft(
      { ...draft, title: '  ', subjectId: null, deadline: '2027-05-09' },
      today,
    )
    expect(check.valid).toBe(false)
    expect(check.errors).toEqual([
      { field: 'title', key: 'goals.error.titleRequired' },
      { field: 'subjectId', key: 'goals.error.subjectRequired' },
      { field: 'deadline', key: 'goals.error.deadlinePast' },
    ])
    for (const error of check.errors) expect(goalErrorKeys).toContain(error.key)
  })

  it('blocks marks outside 0 to 100 for academic, subject and exam goals', () => {
    for (const type of ['academic', 'subject', 'exam'] as const) {
      const check = validateGoalDraft({ ...draft, type, currentValue: -1, targetValue: 101 }, today)
      expect(check.errors).toEqual([
        { field: 'currentValue', key: 'goals.error.currentOutOfRange' },
        { field: 'targetValue', key: 'goals.error.targetOutOfRange' },
      ])
    }
  })

  it('allows values above 100 for study goals such as hours, but not negative ones', () => {
    const hours = { ...draft, type: 'study' as const, subjectId: null, title: 'Study 120 hours' }
    expect(validateGoalDraft({ ...hours, currentValue: 40, targetValue: 120 }, today).valid).toBe(
      true,
    )
    expect(validateGoalDraft({ ...hours, currentValue: -3 }, today).errors).toEqual([
      { field: 'currentValue', key: 'goals.error.currentInvalid' },
    ])
    expect(validateGoalDraft({ ...hours, targetValue: Number.NaN }, today).errors).toEqual([
      { field: 'targetValue', key: 'goals.error.targetInvalid' },
    ])
  })

  it('warns, without blocking, when the target is below the current value', () => {
    const check = validateGoalDraft({ ...draft, currentValue: 75, targetValue: 70 }, today)
    expect(check).toEqual({ valid: true, errors: [], lowerTargetWarning: true })
  })

  it('does not warn when a value is out of range', () => {
    const check = validateGoalDraft({ ...draft, currentValue: 120, targetValue: 70 }, today)
    expect(check.lowerTargetWarning).toBe(false)
  })

  it('refuses a deadline that is not a real day and a very long title', () => {
    const check = validateGoalDraft(
      { ...draft, title: 'a'.repeat(201), deadline: '2027-02-30' },
      today,
    )
    expect(check.errors.map((error) => error.key)).toEqual([
      'goals.error.titleTooLong',
      'goals.error.deadlineInvalid',
    ])
  })
})

describe('groupGoalsByType', () => {
  it('groups in Product Bible order, nearest deadline first, no empty groups', () => {
    const goals = [
      goal('g-personal', { type: 'personal', subjectId: null, deadline: null }),
      goal('g-maths-late', { deadline: '2027-09-01' }),
      goal('g-academic', { type: 'academic', subjectId: null }),
      goal('g-maths-none', { deadline: null }),
      goal('g-maths-soon', { deadline: '2027-05-20' }),
    ]
    expect(
      groupGoalsByType(goals).map((group) => [group.type, group.goals.map((entry) => entry.id)]),
    ).toEqual([
      ['academic', ['g-academic']],
      ['subject', ['g-maths-soon', 'g-maths-late', 'g-maths-none']],
      ['personal', ['g-personal']],
    ])
  })

  it('is empty with no goals', () => {
    expect(groupGoalsByType([])).toEqual([])
  })
})

describe('closestDeadlineGoal', () => {
  it('picks the active, unfinished goal with the nearest deadline still to come', () => {
    const goals = [
      goal('g-later', { deadline: '2027-08-01' }),
      goal('g-overdue', { deadline: '2027-05-01' }),
      goal('g-done', { deadline: '2027-05-12', status: 'completed' }),
      goal('g-reached', { deadline: '2027-05-12', currentValue: 72 }),
      goal('g-no-deadline', { deadline: null }),
      goal('g-soon', { deadline: '2027-05-24' }),
    ]
    expect(closestDeadlineGoal(goals, today)).toEqual({ goal: goals[5], daysLeft: 14 })
  })

  it('includes a goal due today and breaks ties by id', () => {
    const goals = [goal('g-b', { deadline: today }), goal('g-a', { deadline: today })]
    expect(closestDeadlineGoal(goals, today)?.goal.id).toBe('g-a')
    expect(closestDeadlineGoal(goals, today)?.daysLeft).toBe(0)
  })

  it('keeps a goal without a target, since its progress is unknown', () => {
    const onboardingGoal = goal('g-onboarding', { type: 'academic', targetValue: null })
    expect(closestDeadlineGoal([onboardingGoal], today)?.goal.id).toBe('g-onboarding')
  })

  it('returns null when nothing qualifies', () => {
    expect(closestDeadlineGoal([goal('g-none', { deadline: null })], today)).toBeNull()
  })
})
