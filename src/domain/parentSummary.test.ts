import { describe, expect, it } from 'vitest'
import af from '../i18n/af.json'
import en from '../i18n/en.json'
import { isMessageKey, translate } from '../i18n/messages'
import type { Language } from './language'
import { composeParentSummary, parentSummaryKeys, type ParentSummaryInput } from './parentSummary'

function translator(language: Language) {
  return (key: string, params?: Record<string, string | number>) => {
    if (!isMessageKey(key)) throw new Error(`unknown key ${key}`)
    return translate(language, key, params)
  }
}

const week: ParentSummaryInput = {
  firstName: 'Thabo',
  weekStart: '2027-03-08',
  weekEnd: '2027-03-14',
  studyDays: [true, false, true, true, false, false, false],
  minutes: 140,
  tasksDone: 3,
  sessionsDone: 2,
  lessonsCompleted: 1,
  currentStreak: 2,
  nextExam: { kind: 'trial', days: 20 },
  subjects: [
    { name: { en: 'Mathematics', af: 'Wiskunde' }, minutes: 90 },
    { name: { en: 'Physical Sciences', af: 'Fisiese Wetenskappe' }, minutes: 50 },
  ],
  activities: [
    { key: 'planner.activity.pastPaper', count: 1 },
    { key: 'Call my friend', count: 4 },
  ],
  assessmentsCompleted: 0,
}

describe('composeParentSummary', () => {
  it('writes a short English update from summary fields only', () => {
    const summary = composeParentSummary(week, 'en', translator('en'))
    expect(summary.title).toBe("Thabo's week, 8 to 14 March")
    expect(summary.lines).toEqual([
      'Studied on 3 of 7 days, 2 h 20 min in total.',
      'Tasks done: 3. Study sessions done: 2.',
      'Most time on: Mathematics (1 h 30 min), Physical Sciences (50 min).',
      'Suggested activities done: Past paper (1).',
      'Current study streak: 2 days.',
      'WS12 lessons completed this week: 1.',
      'Trial exams start in 20 days.',
    ])
    expect(summary.text.split('\n')).toHaveLength(8)
    expect(summary.text).not.toContain('Call my friend')
  })

  it('translates everything, including the suggested activities, into Afrikaans', () => {
    const summary = composeParentSummary(week, 'af', translator('af'))
    expect(summary.title).toBe('Thabo se week, 8 tot 14 Maart')
    expect(summary.lines).toContain(
      'Meeste tyd aan: Wiskunde (1 uur 30 min), Fisiese Wetenskappe (50 min).',
    )
    expect(summary.lines).toContain(
      `Voorgestelde aktiwiteite voltooi: ${af['planner.activity.pastPaper']} (1).`,
    )
    expect(summary.text).not.toMatch(/planner\.activity/)
  })

  it('keeps a quiet week short and handles a week across two months', () => {
    const quiet = composeParentSummary(
      {
        ...week,
        firstName: null,
        weekStart: '2027-03-29',
        weekEnd: '2027-04-04',
        studyDays: Array(7).fill(false),
        minutes: 0,
        tasksDone: 0,
        sessionsDone: 0,
        lessonsCompleted: 0,
        currentStreak: 0,
        nextExam: { kind: 'final', days: 1 },
        subjects: [],
        activities: [],
      },
      'en',
      translator('en'),
    )
    expect(quiet.title).toBe("Your child's week, 29 March to 4 April")
    expect(quiet.lines).toEqual(['No study recorded this week yet.', 'Final exams start tomorrow.'])
  })

  it('names at most three subjects and says one day and today in words', () => {
    const busy = composeParentSummary(
      {
        ...week,
        currentStreak: 1,
        assessmentsCompleted: 2,
        nextExam: { kind: 'trial', days: 0 },
        subjects: ['A', 'B', 'C', 'D'].map((letter) => ({
          name: { en: letter, af: letter },
          minutes: 60,
        })),
      },
      'en',
      translator('en'),
    )
    expect(busy.lines).toContain('Most time on: A (1 h), B (1 h), C (1 h).')
    expect(busy.lines).toContain('Current study streak: 1 day.')
    expect(busy.lines).toContain('Self-assessments completed this week: 2.')
    expect(busy.lines.at(-1)).toBe('Trial exams start today.')
  })

  it('has every key in English and Afrikaans', () => {
    for (const key of parentSummaryKeys) {
      expect(en, key).toHaveProperty([key])
      expect(af, key).toHaveProperty([key])
    }
  })
})
