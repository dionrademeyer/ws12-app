import { describe, expect, it } from 'vitest'
import { plannerActivityKeys, spansOverlap, type PlannerSession } from './planner'
import { isoWeekday, saClock, saDay } from './saTime'
import {
  buildStarterPlan,
  starterPlanEmptyKeys,
  starterPlanEmptyReasons,
  type StarterPlanPreferences,
} from './starterPlan'

const subjects = [{ id: 'subject-math' }, { id: 'subject-phsc' }, { id: 'subject-eng' }]
const monday = '2027-05-10'

const summary = (plan: ReturnType<typeof buildStarterPlan>) =>
  plan.sessions.map(
    (entry) =>
      `${saDay(entry.startsAt)} ${saClock(entry.startsAt)} ${entry.durationMinutes} ${entry.subjectId} ${entry.activity}`,
  )

describe('buildStarterPlan', () => {
  it('builds a school week of afternoon and evening sessions', () => {
    const plan = buildStarterPlan(
      { studyDays: ['mon', 'tue', 'wed'], studyTimes: ['evening', 'afternoon'] },
      subjects,
      monday,
    )
    expect(plan.emptyReason).toBeNull()
    expect(plan.weekStart).toBe(monday)
    expect(summary(plan)).toEqual([
      '2027-05-10 14:00 45 subject-math planner.activity.revise',
      '2027-05-10 18:00 45 subject-phsc planner.activity.revise',
      '2027-05-11 14:00 45 subject-eng planner.activity.revise',
      '2027-05-11 18:00 45 subject-math planner.activity.practice',
      '2027-05-12 14:00 45 subject-phsc planner.activity.practice',
      '2027-05-12 18:00 45 subject-eng planner.activity.practice',
    ])
    for (const entry of plan.sessions) {
      expect(entry.source).toBe('template')
      expect(entry.startsAt.endsWith('+02:00')).toBe(true)
    }
  })

  it('gives every subject a fair share and runs through the activities', () => {
    const plan = buildStarterPlan(
      { studyDays: [1, 2, 3, 4, 5, 6, 7], studyTimes: ['evening'] },
      subjects.slice(0, 2),
      monday,
    )
    expect(plan.sessions).toHaveLength(14)
    const perSubject = plan.sessions.reduce<Record<string, number>>((counts, entry) => {
      const id = entry.subjectId ?? ''
      counts[id] = (counts[id] ?? 0) + 1
      return counts
    }, {})
    expect(perSubject).toEqual({ 'subject-math': 7, 'subject-phsc': 7 })
    const mathsActivities = plan.sessions
      .filter((entry) => entry.subjectId === 'subject-math')
      .map((entry) => entry.activity)
    expect(mathsActivities.slice(0, 4)).toEqual([...plannerActivityKeys])
    const pastPaper = plan.sessions.find((entry) => entry.activity === 'planner.activity.pastPaper')
    expect(pastPaper?.durationMinutes).toBe(60)
  })

  it('never overlaps, keeps the daily cap and stays inside the chosen bands', () => {
    const plan = buildStarterPlan(
      { studyDays: ['sat', 'sun'], studyTimes: ['morning', 'afternoon', 'evening', 'late'] },
      subjects,
      monday,
      { maxSessionsPerDay: 3 },
    )
    const byDay = new Map<string, number>()
    for (const entry of plan.sessions) {
      const day = saDay(entry.startsAt)
      byDay.set(day, (byDay.get(day) ?? 0) + 1)
      expect([6, 7]).toContain(isoWeekday(day))
    }
    expect([...byDay.values()]).toEqual([3, 3])
    for (const [index, a] of plan.sessions.entries()) {
      for (const b of plan.sessions.slice(index + 1)) expect(spansOverlap(a, b)).toBe(false)
    }
    expect(summary(plan).slice(0, 3)).toEqual([
      '2027-05-15 08:00 45 subject-math planner.activity.revise',
      '2027-05-15 14:00 45 subject-phsc planner.activity.revise',
      '2027-05-15 18:00 45 subject-eng planner.activity.revise',
    ])
  })

  it('fits two late sessions before 23:30 when late is the only band', () => {
    const plan = buildStarterPlan(
      { studyDays: ['thu'], studyTimes: ['late'] },
      subjects,
      '2027-05-13',
    )
    expect(summary(plan)).toEqual([
      '2027-05-13 21:00 45 subject-math planner.activity.revise',
      '2027-05-13 22:15 45 subject-phsc planner.activity.revise',
    ])
  })

  it('uses the Monday of the week it is given and is the same every time', () => {
    const preferences: StarterPlanPreferences = { studyDays: ['wed'], studyTimes: ['evening'] }
    const first = buildStarterPlan(preferences, subjects, '2027-05-14')
    const second = buildStarterPlan(preferences, subjects, '2027-05-14')
    expect(first.weekStart).toBe(monday)
    expect(first).toEqual(second)
    expect(first.sessions[0]?.key).toBe('template:2027-05-12T18:00:00+02:00')
  })

  it('starts from now when the week is already under way', () => {
    const plan = buildStarterPlan(
      { studyDays: ['mon', 'tue', 'wed'], studyTimes: ['afternoon', 'evening'] },
      subjects,
      monday,
      { notBefore: new Date('2027-05-11T15:00:00+02:00') },
    )
    expect(saDay(plan.sessions[0]?.startsAt ?? '')).toBe('2027-05-11')
    expect(saClock(plan.sessions[0]?.startsAt ?? '')).toBe('15:15')
    expect(plan.sessions[0]?.subjectId).toBe('subject-math')
  })

  it('moves to the next free slot around sessions the learner already has', () => {
    const existing: PlannerSession = {
      id: 'mine',
      subjectId: 'subject-eng',
      activity: 'Essay plan',
      startsAt: '2027-05-10T18:30:00+02:00',
      durationMinutes: 30,
      notes: null,
      status: 'planned',
      source: 'learner',
    }
    const plan = buildStarterPlan(
      { studyDays: ['mon'], studyTimes: ['evening'] },
      subjects,
      monday,
      {
        existing: [existing],
      },
    )
    expect(summary(plan)).toEqual(['2027-05-10 19:15 45 subject-math planner.activity.revise'])
    expect(plan.sessions.some((entry) => spansOverlap(entry, existing))).toBe(false)
  })

  it('plans over old proposals, since a new starter plan replaces them', () => {
    const oldProposal: PlannerSession = {
      id: 'old-proposal',
      subjectId: 'subject-math',
      activity: 'planner.activity.revise',
      startsAt: '2027-05-10T18:00:00+02:00',
      durationMinutes: 45,
      notes: null,
      status: 'proposed',
      source: 'template',
    }
    const plan = buildStarterPlan(
      { studyDays: ['mon'], studyTimes: ['evening'] },
      subjects,
      monday,
      { existing: [oldProposal], maxSessionsPerDay: 1 },
    )
    expect(summary(plan)).toEqual(['2027-05-10 18:00 45 subject-math planner.activity.revise'])
  })

  it('ignores duplicate subjects and unknown day numbers', () => {
    const plan = buildStarterPlan(
      { studyDays: [1, 9, 0], studyTimes: ['evening'] },
      [{ id: 'subject-math' }, { id: 'subject-math' }],
      monday,
      { maxSessionsPerDay: 1 },
    )
    expect(summary(plan)).toEqual(['2027-05-10 18:00 45 subject-math planner.activity.revise'])
  })

  it('returns an empty plan with a reason the UI can show', () => {
    const reason = (
      studyDays: StarterPlanPreferences['studyDays'],
      studyTimes: StarterPlanPreferences['studyTimes'],
      list = subjects,
      notBefore?: Date,
    ) => buildStarterPlan({ studyDays, studyTimes }, list, monday, notBefore ? { notBefore } : {})
    expect(reason([], ['evening'])).toEqual({
      weekStart: monday,
      sessions: [],
      emptyReason: 'no_study_days',
    })
    expect(reason(['mon'], []).emptyReason).toBe('no_study_times')
    expect(reason(['mon'], ['evening'], []).emptyReason).toBe('no_subjects')
    expect(reason(['mon'], ['morning'], subjects, new Date('2027-05-10T12:00:00+02:00'))).toEqual({
      weekStart: monday,
      sessions: [],
      emptyReason: 'no_free_time',
    })
    for (const key of starterPlanEmptyReasons)
      expect(starterPlanEmptyKeys[key]).toMatch(/^planner\./)
  })

  it('refuses a week start that is not a calendar day', () => {
    expect(() =>
      buildStarterPlan({ studyDays: ['mon'], studyTimes: ['evening'] }, subjects, '10 May'),
    ).toThrow(RangeError)
  })
})
