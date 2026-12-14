import { describe, expect, it } from 'vitest'
import af from '../i18n/af.json'
import en from '../i18n/en.json'
import { translate } from '../i18n/messages'
import {
  daysBetween,
  localClock,
  nextWinMessageKeys,
  recommendNextWin,
  subjectPercentage,
  type NextWin,
  type NextWinGoal,
  type NextWinSnapshot,
  type NextWinSubject,
  type NextWinTask,
} from './nextWin'
import { nextWinConfig } from './nextWinConfig'

// Monday 10 May 2027 is a school week; times are South African (UTC+2).
const at = (local: string) => new Date(`${local}+02:00`)
const monday = at('2027-05-10T10:00:00')
const thursday = at('2027-05-13T10:00:00')

const maths: NextWinSubject = {
  code: 'MATH',
  name: 'Mathematics',
  targetMark: 70,
  currentMark: 64,
  recentMarks: [68, 66, 65],
  lastPracticeOn: '2027-05-09',
}

const physics: NextWinSubject = {
  code: 'PHSC',
  name: 'Physical Sciences',
  targetMark: 65,
  currentMark: 62,
  recentMarks: [],
  lastPracticeOn: '2027-05-07',
}

const loNotes: NextWinTask = {
  id: 'task-lo',
  label: 'Life Orientation: notes',
  done: false,
  startsAt: null,
}
const mathsExercise: NextWinTask = {
  id: 'task-math',
  label: 'Mathematics: exercise 4',
  done: true,
  startsAt: '09:00',
}
const tasks: NextWinTask[] = [
  loNotes,
  { id: 'task-phsc', label: 'Physical Sciences: past paper', done: false, startsAt: '16:00' },
  mathsExercise,
  { id: 'task-eng', label: 'English: essay plan', done: false, startsAt: '14:30' },
]

const mathsGoal: NextWinGoal = {
  id: 'goal-math',
  title: 'Improve Mathematics from 55 to 70 percent',
  createdOn: '2027-02-01',
  deadline: '2027-09-01',
  progressPercent: 50,
}

// A learner on track: nothing urgent, so the default rule picks the next task.
function snapshot(overrides: Partial<NextWinSnapshot> = {}): NextWinSnapshot {
  return {
    now: monday,
    examDates: [
      { kind: 'trial', date: '2027-08-30' },
      { kind: 'final', date: '2027-10-25' },
    ],
    todayTasks: tasks,
    lesson: { season: 'in', week: 19, done: false },
    subjects: [maths, physics],
    goals: [mathsGoal],
    streak: { currentLength: 5, lastActiveOn: '2027-05-10' },
    ...overrides,
  }
}

const ruleOf = (input: NextWinSnapshot) => recommendNextWin(input).rule

describe('recommendNextWin', () => {
  describe('rule 1: no exam date', () => {
    it('asks for an exam date before anything else', () => {
      const win = recommendNextWin(snapshot({ examDates: [], todayTasks: [] }))
      expect(win).toEqual({
        id: 'set_exam_date',
        rule: 'set_exam_date',
        priority: 1,
        titleKey: 'nextWin.setExamDate.title',
        bodyKey: 'nextWin.setExamDate.body',
        actionKey: 'nextWin.setExamDate.action',
        params: {},
        route: '/app/profile',
      })
    })

    it('treats dates that are not real days as missing', () => {
      expect(ruleOf(snapshot({ examDates: [{ kind: 'trial', date: '2027-02-30' }] }))).toBe(
        'set_exam_date',
      )
    })

    it('is skipped when the WS12 calendar or the learner gave a date', () => {
      expect(ruleOf(snapshot({ examDates: [{ kind: 'final', date: '2027-10-25' }] }))).not.toBe(
        'set_exam_date',
      )
    })
  })

  describe('rule 2: no plan for today', () => {
    it('asks to plan today when there are no tasks, ahead of later rules', () => {
      const win = recommendNextWin(snapshot({ now: thursday, todayTasks: [] }))
      expect(win.rule).toBe('plan_today')
      expect(win.priority).toBe(2)
      expect(win.route).toBe('/app/planner')
    })
  })

  describe('rule 3: this week lesson', () => {
    it('nudges from Thursday when the lesson is not done', () => {
      const win = recommendNextWin(snapshot({ now: thursday }))
      expect(win).toMatchObject({
        id: 'read_lesson:19',
        rule: 'read_lesson',
        priority: 3,
        params: { week: 19 },
        route: '/app/journey',
      })
    })

    it('waits until Thursday', () => {
      expect(ruleOf(snapshot({ now: at('2027-05-12T20:00:00') }))).toBe('next_task')
    })

    it('still applies on Sunday', () => {
      expect(ruleOf(snapshot({ now: at('2027-05-16T08:00:00') }))).toBe('read_lesson')
    })

    it('is skipped once the lesson is done', () => {
      const lesson = { season: 'in', week: 19, done: true } as const
      expect(ruleOf(snapshot({ now: thursday, lesson }))).toBe('next_task')
    })

    it('offers the MLS 1 preview once in pre-season, on any weekday', () => {
      const preSeason = snapshot({
        now: at('2026-11-30T10:00:00'),
        examDates: [{ kind: 'trial', date: '2027-08-30' }],
        lesson: { season: 'pre', previewOffered: false, previewRead: false },
      })
      expect(recommendNextWin(preSeason)).toMatchObject({
        id: 'read_preview',
        rule: 'read_preview',
        priority: 3,
        route: '/app/journey',
      })
      const offered = { season: 'pre', previewOffered: true, previewRead: false } as const
      expect(ruleOf({ ...preSeason, lesson: offered })).toBe('next_task')
      const read = { season: 'pre', previewOffered: false, previewRead: true } as const
      expect(ruleOf({ ...preSeason, lesson: read })).toBe('next_task')
    })

    it('is skipped when there is no lesson season', () => {
      expect(ruleOf(snapshot({ now: thursday, lesson: { season: 'none' } }))).toBe('next_task')
    })
  })

  describe('rule 4: subject that needs attention', () => {
    const weakMaths: NextWinSubject = {
      ...maths,
      recentMarks: [55, 58, 52],
      lastPracticeOn: '2027-05-02',
    }

    it('suggests a 20-minute session when 10 points below target and idle for 8 days', () => {
      const win = recommendNextWin(snapshot({ subjects: [weakMaths, physics] }))
      expect(win).toEqual({
        id: 'subject_practice:MATH',
        rule: 'subject_practice',
        priority: 4,
        titleKey: 'nextWin.subjectPractice.title',
        bodyKey: 'nextWin.subjectPractice.body',
        actionKey: 'nextWin.subjectPractice.action',
        params: { subject: 'Mathematics', minutes: 20, mark: 55, target: 70, days: 7 },
        route: '/app/planner',
      })
    })

    it('counts exactly 7 days without practice, but not 6', () => {
      const sevenDays = { ...weakMaths, lastPracticeOn: '2027-05-03' }
      const sixDays = { ...weakMaths, lastPracticeOn: '2027-05-04' }
      expect(ruleOf(snapshot({ subjects: [sevenDays] }))).toBe('subject_practice')
      expect(ruleOf(snapshot({ subjects: [sixDays] }))).toBe('next_task')
    })

    it('needs a gap of at least 10 points', () => {
      const exactlyTen = { ...weakMaths, recentMarks: [60, 60, 60] }
      const nine = { ...weakMaths, recentMarks: [61, 61, 61] }
      expect(ruleOf(snapshot({ subjects: [exactlyTen] }))).toBe('subject_practice')
      expect(ruleOf(snapshot({ subjects: [nine] }))).toBe('next_task')
    })

    it('treats a subject never practised as idle', () => {
      const never = { ...weakMaths, lastPracticeOn: null }
      expect(ruleOf(snapshot({ subjects: [never] }))).toBe('subject_practice')
    })

    it('uses the current mark when no marks are logged and skips subjects without a mark or target', () => {
      const fromCurrent = { ...weakMaths, recentMarks: [], currentMark: 50 }
      const noMark = { ...weakMaths, recentMarks: [], currentMark: null }
      const noTarget = { ...weakMaths, targetMark: null }
      expect(recommendNextWin(snapshot({ subjects: [fromCurrent] })).params.mark).toBe(50)
      expect(ruleOf(snapshot({ subjects: [noMark, noTarget] }))).toBe('next_task')
    })

    it('ties: the biggest gap wins, then the longest without practice, then the subject code', () => {
      const weakPhysics: NextWinSubject = {
        ...physics,
        recentMarks: [40],
        lastPracticeOn: '2027-04-01',
      }
      expect(recommendNextWin(snapshot({ subjects: [weakMaths, weakPhysics] })).id).toBe(
        'subject_practice:PHSC',
      )

      const sameGapNever = { ...weakPhysics, targetMark: 55, lastPracticeOn: null }
      const sameGapMaths = { ...weakMaths, recentMarks: [55, 55, 55] }
      expect(recommendNextWin(snapshot({ subjects: [sameGapMaths, sameGapNever] })).id).toBe(
        'subject_practice:PHSC',
      )

      const accounting: NextWinSubject = { ...sameGapMaths, code: 'ACCN', name: 'Accounting' }
      expect(recommendNextWin(snapshot({ subjects: [sameGapMaths, accounting] })).id).toBe(
        'subject_practice:ACCN',
      )
    })
  })

  describe('rule 4, version 2: weak areas, exams and practice that dropped', () => {
    const wednesday = at('2027-05-12T10:00:00')
    const weakMaths: NextWinSubject = {
      ...maths,
      id: 'subject-math',
      recentMarks: [55, 58, 52],
      lastPracticeOn: '2027-05-07',
    }

    it('opens the Planner with the weak subject when its id is known', () => {
      const win = recommendNextWin(
        snapshot({ subjects: [{ ...weakMaths, lastPracticeOn: '2027-05-02' }] }),
      )
      expect(win.subjectId).toBe('subject-math')
      expect(
        recommendNextWin(snapshot({ subjects: [{ ...maths, recentMarks: [50] }] })).subjectId,
      ).toBeUndefined()
    })

    it('asks for weak subject practice after 3 idle days instead of 7 when an exam is close', () => {
      const examClose = snapshot({
        subjects: [weakMaths],
        examDates: [{ kind: 'trial', date: '2027-06-01' }],
      })
      expect(recommendNextWin(examClose)).toMatchObject({
        rule: 'subject_practice',
        params: { days: 3 },
      })
      const twoDays = { ...weakMaths, lastPracticeOn: '2027-05-08' }
      expect(ruleOf({ ...examClose, subjects: [twoDays] })).not.toBe('subject_practice')
      expect(ruleOf(snapshot({ subjects: [weakMaths] }))).toBe('next_task')
    })

    const dropping: NextWinSubject = {
      ...maths,
      id: 'subject-math',
      minutesThisWeek: 20,
      minutesLastWeek: 90,
    }

    it('says when practice in a subject has dropped below half of last week', () => {
      const win = recommendNextWin(snapshot({ now: wednesday, subjects: [dropping, physics] }))
      expect(win).toEqual({
        id: 'practice_dropped:MATH',
        rule: 'practice_dropped',
        priority: 4,
        titleKey: 'nextWin.practiceDropped.title',
        bodyKey: 'nextWin.practiceDropped.body',
        actionKey: 'nextWin.practiceDropped.action',
        params: { subject: 'Mathematics', minutes: 20, thisWeek: 20, lastWeek: 90 },
        route: '/app/planner',
        subjectId: 'subject-math',
      })
    })

    it('waits until Wednesday and ignores small or steady weeks', () => {
      expect(ruleOf(snapshot({ subjects: [dropping] }))).toBe('next_task')
      const half = { ...dropping, minutesThisWeek: 45 }
      const little = { ...dropping, minutesThisWeek: 0, minutesLastWeek: 59 }
      const unknown = { ...maths, minutesThisWeek: undefined, minutesLastWeek: 90 }
      for (const subject of [half, little, unknown]) {
        expect(ruleOf(snapshot({ now: wednesday, subjects: [subject] }))).toBe('next_task')
      }
      const sixty = { ...dropping, minutesThisWeek: 0, minutesLastWeek: 60 }
      expect(ruleOf(snapshot({ now: wednesday, subjects: [sixty] }))).toBe('practice_dropped')
    })

    it('puts a weak subject before a drop, and picks the biggest drop', () => {
      const weak = { ...weakMaths, lastPracticeOn: '2027-05-01' }
      const physicsDrop = { ...physics, minutesThisWeek: 0, minutesLastWeek: 120 }
      expect(ruleOf(snapshot({ now: wednesday, subjects: [physicsDrop, weak] }))).toBe(
        'subject_practice',
      )
      expect(
        recommendNextWin(snapshot({ now: wednesday, subjects: [dropping, physicsDrop] })).id,
      ).toBe('practice_dropped:PHSC')
    })

    it('comes before goals, the streak and exams', () => {
      const urgent = snapshot({
        now: at('2027-05-12T19:00:00'),
        subjects: [dropping],
        goals: [{ ...mathsGoal, deadline: '2027-05-15' }],
        todayTasks: [loNotes],
        streak: { currentLength: 3, lastActiveOn: '2027-05-11' },
        examDates: [{ kind: 'trial', date: '2027-05-20' }],
      })
      expect(ruleOf(urgent)).toBe('practice_dropped')
    })
  })

  describe('rule 5: goal deadline close and behind schedule', () => {
    // Set on 13 April with a deadline on 20 May: 27 of 37 days gone, so about 73 percent expected.
    const behindGoal: NextWinGoal = {
      id: 'goal-phsc',
      title: 'Finish all Physical Sciences past papers',
      createdOn: '2027-04-13',
      deadline: '2027-05-20',
      progressPercent: 40,
    }

    it('suggests continuing the goal', () => {
      const win = recommendNextWin(snapshot({ goals: [mathsGoal, behindGoal] }))
      expect(win).toMatchObject({
        id: 'goal_behind:goal-phsc',
        rule: 'goal_behind',
        priority: 5,
        params: { goal: 'Finish all Physical Sciences past papers', days: 10 },
        route: '/app/goals',
      })
    })

    it('is skipped when the goal is on schedule or complete', () => {
      expect(ruleOf(snapshot({ goals: [{ ...behindGoal, progressPercent: 80 }] }))).toBe(
        'next_task',
      )
      expect(ruleOf(snapshot({ goals: [{ ...behindGoal, progressPercent: 100 }] }))).toBe(
        'next_task',
      )
    })

    it('looks only at deadlines from today to 14 days ahead', () => {
      const dueToday = { ...behindGoal, deadline: '2027-05-10' }
      const in14 = { ...behindGoal, deadline: '2027-05-24' }
      const in15 = { ...behindGoal, deadline: '2027-05-25' }
      const overdue = { ...behindGoal, deadline: '2027-05-09' }
      expect(ruleOf(snapshot({ goals: [dueToday] }))).toBe('goal_behind')
      expect(ruleOf(snapshot({ goals: [in14] }))).toBe('goal_behind')
      expect(ruleOf(snapshot({ goals: [in15] }))).toBe('next_task')
      expect(ruleOf(snapshot({ goals: [overdue] }))).toBe('next_task')
    })

    it('ties: the nearest deadline wins, then the furthest behind, then the goal id', () => {
      const later = { ...behindGoal, id: 'goal-a', deadline: '2027-05-22', progressPercent: 0 }
      expect(recommendNextWin(snapshot({ goals: [later, behindGoal] })).id).toBe(
        'goal_behind:goal-phsc',
      )
      const furtherBehind = { ...behindGoal, id: 'goal-z', progressPercent: 10 }
      expect(recommendNextWin(snapshot({ goals: [behindGoal, furtherBehind] })).id).toBe(
        'goal_behind:goal-z',
      )
      const twin = { ...behindGoal, id: 'goal-b' }
      expect(recommendNextWin(snapshot({ goals: [behindGoal, twin] })).id).toBe(
        'goal_behind:goal-b',
      )
    })
  })

  describe('rule 6: streak at risk', () => {
    const evening = at('2027-05-10T17:00:00')
    const atRisk = {
      now: evening,
      streak: { currentLength: 6, lastActiveOn: '2027-05-09' },
      todayTasks: tasks.map((task) => ({ ...task, done: false })),
    }

    it('asks for one task after 17:00 when active yesterday and not today', () => {
      expect(recommendNextWin(snapshot(atRisk))).toMatchObject({
        id: 'keep_streak',
        rule: 'keep_streak',
        priority: 6,
        params: { days: 6 },
        route: '/app/planner',
      })
    })

    it('waits until 17:00 South African time', () => {
      expect(ruleOf(snapshot({ ...atRisk, now: at('2027-05-10T16:59:00') }))).toBe('next_task')
      expect(ruleOf(snapshot({ ...atRisk, now: new Date('2027-05-10T15:30:00Z') }))).toBe(
        'keep_streak',
      )
    })

    it('is skipped once a task is ticked today', () => {
      expect(ruleOf(snapshot({ ...atRisk, todayTasks: tasks }))).toBe('next_task')
    })

    it('is skipped when the streak is already broken or empty', () => {
      const broken = { currentLength: 6, lastActiveOn: '2027-05-08' }
      const empty = { currentLength: 0, lastActiveOn: null }
      expect(ruleOf(snapshot({ ...atRisk, streak: broken }))).toBe('next_task')
      expect(ruleOf(snapshot({ ...atRisk, streak: empty }))).toBe('next_task')
    })
  })

  describe('rule 7: exam within 30 days', () => {
    const august = at('2027-08-10T10:00:00')
    const lesson = { season: 'in', week: 32, done: true } as const

    it('points to the exam preparation plan for the nearest exam', () => {
      const win = recommendNextWin(snapshot({ now: august, lesson, goals: [] }))
      expect(win).toEqual({
        id: 'exam_soon:trial',
        rule: 'exam_soon',
        priority: 7,
        titleKey: 'nextWin.examSoon.title',
        bodyKey: 'nextWin.examSoon.bodyTrial',
        actionKey: 'nextWin.examSoon.action',
        params: { days: 20 },
        route: '/app/planner',
      })
    })

    it('includes day 30 and leaves out day 31', () => {
      const day30 = [{ kind: 'trial', date: '2027-09-09' }] as const
      const day31 = [{ kind: 'trial', date: '2027-09-10' }] as const
      expect(ruleOf(snapshot({ now: august, lesson, examDates: [...day30] }))).toBe('exam_soon')
      expect(ruleOf(snapshot({ now: august, lesson, examDates: [...day31] }))).toBe('next_task')
    })

    it('moves on to the finals once the trials are past', () => {
      const october = at('2027-10-13T10:00:00')
      const win = recommendNextWin(snapshot({ now: october, lesson, goals: [] }))
      expect(win.id).toBe('exam_soon:final')
      expect(win.bodyKey).toBe('nextWin.examSoon.bodyFinal')
      expect(win.params).toEqual({ days: 12 })
    })

    it('says today and tomorrow in words', () => {
      const trialEve = at('2027-08-29T10:00:00')
      const trialDay = at('2027-08-30T10:00:00')
      const finalDay = at('2027-10-25T10:00:00')
      expect(recommendNextWin(snapshot({ now: trialEve, lesson, goals: [] })).bodyKey).toBe(
        'nextWin.examSoon.bodyTrialTomorrow',
      )
      expect(recommendNextWin(snapshot({ now: trialDay, lesson, goals: [] })).bodyKey).toBe(
        'nextWin.examSoon.bodyTrialToday',
      )
      expect(recommendNextWin(snapshot({ now: finalDay, lesson, goals: [] })).bodyKey).toBe(
        'nextWin.examSoon.bodyFinalToday',
      )
      const finalEve = at('2027-10-24T10:00:00')
      expect(recommendNextWin(snapshot({ now: finalEve, lesson, goals: [] })).bodyKey).toBe(
        'nextWin.examSoon.bodyFinalTomorrow',
      )
    })

    it('ties: on the same day the trial comes first', () => {
      const sameDay = [
        { kind: 'final', date: '2027-08-20' },
        { kind: 'trial', date: '2027-08-20' },
      ] as const
      expect(recommendNextWin(snapshot({ now: august, lesson, examDates: [...sameDay] })).id).toBe(
        'exam_soon:trial',
      )
    })
  })

  describe('rule 8: default', () => {
    it('picks the earliest unticked task, untimed tasks last', () => {
      expect(recommendNextWin(snapshot())).toEqual({
        id: 'next_task:task-eng',
        rule: 'next_task',
        priority: 8,
        titleKey: 'nextWin.nextTask.title',
        bodyKey: 'nextWin.nextTask.body',
        actionKey: 'nextWin.nextTask.action',
        params: { task: 'English: essay plan' },
        route: '/app/planner',
      })
    })

    it('ties: tasks at the same time keep the plan order', () => {
      const sameTime: NextWinTask[] = [
        { id: 'first', label: 'Accounting: ledger', done: false, startsAt: '15:00' },
        { id: 'second', label: 'History: source work', done: false, startsAt: '15:00' },
      ]
      expect(recommendNextWin(snapshot({ todayTasks: sameTime })).id).toBe('next_task:first')
      const untimed = sameTime.map((task) => ({ ...task, startsAt: null }))
      expect(recommendNextWin(snapshot({ todayTasks: untimed })).id).toBe('next_task:first')
    })

    it('says the day is done when every task is ticked', () => {
      const allDone = tasks.map((task) => ({ ...task, done: true }))
      expect(recommendNextWin(snapshot({ todayTasks: allDone }))).toMatchObject({
        id: 'day_done',
        rule: 'day_done',
        priority: 8,
        route: '/app/progress',
      })
    })
  })

  describe('rule order', () => {
    // Thursday evening, 11 days before the trials, and every rule from 3 to 7 applies.
    const everything = snapshot({
      now: at('2027-08-19T18:00:00'),
      todayTasks: tasks.map((task) => ({ ...task, done: false })),
      lesson: { season: 'in', week: 33, done: false },
      subjects: [{ ...maths, recentMarks: [50], lastPracticeOn: null }],
      goals: [{ ...mathsGoal, progressPercent: 20 }],
      streak: { currentLength: 9, lastActiveOn: '2027-08-18' },
    })

    it('takes the first rule that applies, then the next as each is resolved', () => {
      const steps: [string, Partial<NextWinSnapshot>][] = [
        ['read_lesson', {}],
        ['subject_practice', { lesson: { season: 'in', week: 33, done: true } }],
        ['goal_behind', { subjects: [] }],
        ['keep_streak', { goals: [] }],
        ['exam_soon', { streak: { currentLength: 9, lastActiveOn: '2027-08-19' } }],
        ['next_task', { examDates: [{ kind: 'final', date: '2027-10-25' }] }],
      ]
      let current = everything
      const seen = steps.map(([, change]) => {
        current = { ...current, ...change }
        return ruleOf(current)
      })
      expect(seen).toEqual(steps.map(([rule]) => rule))
    })

    it('gives the same answer for the same snapshot and does not change it', () => {
      const frozen = structuredClone(everything)
      const first = recommendNextWin(everything)
      expect(recommendNextWin(everything)).toEqual(first)
      expect(everything).toEqual(frozen)
    })

    it('reads thresholds from the config', () => {
      const strict = { ...nextWinConfig, examWindowDays: 5 }
      const august = snapshot({
        now: at('2027-08-10T10:00:00'),
        lesson: { season: 'none' },
        goals: [],
      })
      expect(recommendNextWin(august).rule).toBe('exam_soon')
      expect(recommendNextWin(august, strict).rule).toBe('next_task')
    })
  })
})

describe('Next Win strings', () => {
  const practice = recommendNextWin(
    snapshot({ subjects: [{ ...maths, recentMarks: [50], lastPracticeOn: null }] }),
  )
  const samples: NextWin[] = [
    recommendNextWin(snapshot({ examDates: [] })),
    recommendNextWin(snapshot({ todayTasks: [] })),
    recommendNextWin(snapshot({ now: thursday })),
    recommendNextWin(
      snapshot({ lesson: { season: 'pre', previewOffered: false, previewRead: false } }),
    ),
    practice,
    recommendNextWin(
      snapshot({
        now: at('2027-05-12T10:00:00'),
        subjects: [{ ...maths, minutesThisWeek: 0, minutesLastWeek: 90 }],
      }),
    ),
    recommendNextWin(snapshot({ goals: [{ ...mathsGoal, deadline: '2027-05-15' }] })),
    recommendNextWin(
      snapshot({
        now: at('2027-05-10T19:00:00'),
        todayTasks: [loNotes],
        streak: { currentLength: 3, lastActiveOn: '2027-05-09' },
      }),
    ),
    recommendNextWin(snapshot({ now: at('2027-08-10T10:00:00'), lesson: { season: 'none' } })),
    recommendNextWin(snapshot()),
    recommendNextWin(snapshot({ todayTasks: [mathsExercise] })),
  ]

  it('covers every rule in the samples', () => {
    expect(new Set(samples.map((win) => win.rule)).size).toBe(11)
  })

  it('has every key in English and Afrikaans', () => {
    for (const key of nextWinMessageKeys) {
      expect(en, key).toHaveProperty([key])
      expect(af, key).toHaveProperty([key])
    }
  })

  it('fills every placeholder with the params it returns, in both languages', () => {
    for (const win of samples) {
      for (const key of [win.titleKey, win.bodyKey, win.actionKey]) {
        for (const language of ['en', 'af'] as const) {
          const text = translate(language, key, win.params)
          expect(text, `${language} ${key}`).not.toMatch(/[{}]/)
        }
      }
    }
    expect(translate('en', 'nextWin.subjectPractice.title', practice.params)).toBe(
      'Start a 20-minute Mathematics session',
    )
    expect(translate('af', 'nextWin.subjectPractice.title', practice.params)).toBe(
      "Begin 'n Mathematics-sessie van 20 minute",
    )
  })
})

describe('helpers', () => {
  it('reads the day, weekday and hour in South African time', () => {
    expect(localClock(new Date('2027-05-10T22:30:00Z'))).toEqual({
      today: '2027-05-11',
      weekday: 2,
      hour: 0,
    })
    expect(localClock(new Date('2027-05-16T12:00:00Z'))).toEqual({
      today: '2027-05-16',
      weekday: 7,
      hour: 14,
    })
  })

  it('counts whole days and rejects dates that do not exist', () => {
    expect(daysBetween('2027-02-27', '2027-03-01')).toBe(2)
    expect(daysBetween('2027-05-10', '2027-05-03')).toBe(-7)
    expect(daysBetween('2027-02-29', '2027-03-01')).toBeNull()
    expect(daysBetween('10 May 2027', '2027-05-11')).toBeNull()
  })

  it('averages the three most recent marks', () => {
    expect(subjectPercentage({ recentMarks: [60, 70, 80, 10], currentMark: 30 })).toBe(70)
    expect(subjectPercentage({ recentMarks: [], currentMark: 30 })).toBe(30)
    expect(subjectPercentage({ recentMarks: [], currentMark: null })).toBeNull()
  })
})
