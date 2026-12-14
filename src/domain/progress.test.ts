import { describe, expect, it } from 'vitest'
import {
  barHeight,
  chartSummary,
  hoursAndMinutes,
  overallProgress,
  subjectStanding,
  validateMarkDraft,
  weakestSubject,
  type SubjectMarks,
} from './progress'
import { nextWinConfig } from './nextWinConfig'

const maths: SubjectMarks = {
  subjectId: 'math',
  targetMark: 70,
  currentMark: 50,
  recentMarks: [72, 60, 75, 20],
}

describe('subjectStanding', () => {
  it('averages the three newest marks and says how many it used', () => {
    expect(subjectStanding(maths)).toEqual({
      subjectId: 'math',
      percent: 69,
      source: 'marks',
      basedOn: 3,
      targetMark: 70,
      gap: 1,
      needsAttention: false,
    })
    expect(subjectStanding({ ...maths, recentMarks: [61] })).toMatchObject({
      percent: 61,
      basedOn: 1,
    })
  })

  it('falls back to the current mark, then to no number at all', () => {
    expect(subjectStanding({ ...maths, recentMarks: [] })).toMatchObject({
      percent: 50,
      source: 'current',
      basedOn: 0,
      needsAttention: true,
    })
    expect(subjectStanding({ ...maths, recentMarks: [], currentMark: null })).toMatchObject({
      percent: null,
      source: 'none',
      gap: null,
      needsAttention: false,
    })
  })

  it('needs attention from 10 points below the target, not 9.9', () => {
    expect(subjectStanding({ ...maths, recentMarks: [60] }).needsAttention).toBe(true)
    expect(subjectStanding({ ...maths, recentMarks: [60.1] }).needsAttention).toBe(false)
    expect(subjectStanding({ ...maths, recentMarks: [40], targetMark: null })).toMatchObject({
      gap: null,
      needsAttention: false,
    })
    expect(subjectStanding({ ...maths, recentMarks: [90] }).gap).toBeNull()
  })

  it('reads the threshold from the config', () => {
    const strict = { ...nextWinConfig, attentionGapPoints: 2 }
    expect(subjectStanding({ ...maths, recentMarks: [67] }, strict).needsAttention).toBe(true)
  })
})

describe('weakestSubject', () => {
  it('picks the biggest gap, then the lowest percentage, then the first', () => {
    const standings = [
      subjectStanding({ ...maths, subjectId: 'a', recentMarks: [55] }),
      subjectStanding({ ...maths, subjectId: 'b', recentMarks: [40] }),
      subjectStanding({ ...maths, subjectId: 'c', recentMarks: [68] }),
    ]
    expect(weakestSubject(standings)?.subjectId).toBe('b')
    const tie = [
      subjectStanding({ ...maths, subjectId: 'x', targetMark: 60, recentMarks: [45] }),
      subjectStanding({ ...maths, subjectId: 'y', targetMark: 50, recentMarks: [35] }),
      subjectStanding({ ...maths, subjectId: 'z', targetMark: 50, recentMarks: [35] }),
    ]
    expect(weakestSubject(tie)?.subjectId).toBe('y')
    expect(weakestSubject([standings[2]!])).toBeNull()
  })
})

describe('overallProgress', () => {
  it('is tasks done over tasks planned this week, or null with nothing planned', () => {
    expect(overallProgress({ tasksPlanned: 4, tasksDone: 1 })).toBe(25)
    expect(overallProgress({ tasksPlanned: 3, tasksDone: 2 })).toBe(67)
    expect(overallProgress({ tasksPlanned: 2, tasksDone: 5 })).toBe(100)
    expect(overallProgress({ tasksPlanned: 0, tasksDone: 0 })).toBeNull()
  })
})

describe('charts', () => {
  const week = [
    { on: '2027-03-08', minutes: 0 },
    { on: '2027-03-09', minutes: 40 },
    { on: '2027-03-10', minutes: 90 },
    { on: '2027-03-11', minutes: 90 },
    { on: 'not a day', minutes: 500 },
  ]

  it('sums the days, counts study days and finds the best day', () => {
    expect(chartSummary(week)).toEqual({
      total: 220,
      activeDays: 3,
      best: { on: '2027-03-10', minutes: 90 },
      scaleMax: 90,
    })
    expect(chartSummary([{ on: '2027-03-08', minutes: 0 }])).toEqual({
      total: 0,
      activeDays: 0,
      best: null,
      scaleMax: 30,
    })
  })

  it('sizes bars against the scale with a visible stub for short days', () => {
    expect(barHeight(90, 90)).toBe(100)
    expect(barHeight(45, 90)).toBe(50)
    expect(barHeight(1, 600)).toBe(4)
    expect(barHeight(0, 90)).toBe(0)
  })

  it('splits minutes into hours and minutes', () => {
    expect(hoursAndMinutes(135)).toEqual({ hours: 2, minutes: 15 })
    expect(hoursAndMinutes(45)).toEqual({ hours: 0, minutes: 45 })
    expect(hoursAndMinutes(-5)).toEqual({ hours: 0, minutes: 0 })
  })
})

describe('validateMarkDraft', () => {
  const today = '2027-03-10'
  const ok = { subjectId: 'math', mark: '64', recordedOn: today }

  it('accepts a mark like the server does', () => {
    expect(validateMarkDraft(ok, today, ['math'])).toEqual({ mark: 64, errors: [] })
    expect(validateMarkDraft({ ...ok, mark: '72,5' }, today, ['math']).mark).toBe(72.5)
    expect(
      validateMarkDraft({ ...ok, mark: '0', recordedOn: '2025-03-11' }, today, ['math']),
    ).toEqual({ mark: 0, errors: [] })
  })

  it('names every field that is wrong', () => {
    expect(
      validateMarkDraft({ subjectId: '', mark: '', recordedOn: '' }, today, ['math']).errors,
    ).toEqual(['subjectId', 'mark', 'recordedOn'])
    for (const mark of ['101', '-1', 'abc', '50.123', '1e2']) {
      expect(validateMarkDraft({ ...ok, mark }, today, ['math']).errors, mark).toEqual(['mark'])
    }
    for (const recordedOn of ['2027-03-11', '2025-03-09', '2027-02-30']) {
      expect(validateMarkDraft({ ...ok, recordedOn }, today, ['math']).errors).toEqual([
        'recordedOn',
      ])
    }
    expect(validateMarkDraft(ok, today, ['phsc']).errors).toEqual(['subjectId'])
  })
})
