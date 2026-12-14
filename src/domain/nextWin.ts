// Your Next Win, rule-based (Product Bible 7.3), version 2 from Sprint 5: it reads the learner's
// goals, study activity per subject, marks (weak areas) and upcoming exams. A pure function: the
// same snapshot always gives the same single recommendation, and every recommendation says which
// rule chose it.

import { nextWinConfig, type NextWinConfig } from './nextWinConfig'

export type ExamKind = 'trial' | 'final'

export interface NextWinExamDate {
  kind: ExamKind
  // A South African calendar day, YYYY-MM-DD.
  date: string
}

export interface NextWinTask {
  id: string
  // Display text for the task in the learner's language, for example "Mathematics: past paper".
  label: string
  done: boolean
  // Planned start time, HH:MM, or null when the task has no time.
  startsAt: string | null
}

export type NextWinLesson =
  | { season: 'pre'; previewOffered: boolean; previewRead: boolean }
  | { season: 'in'; week: number; done: boolean }
  | { season: 'none' }

export interface NextWinSubject {
  // The subject's id, so the action can open the Planner with this subject. Optional because a
  // snapshot may be built from names only.
  id?: string
  code: string
  // Subject name in the learner's language.
  name: string
  targetMark: number | null
  currentMark: number | null
  // Logged subject_marks, newest first.
  recentMarks: number[]
  // Last day with practice in this subject, YYYY-MM-DD, or null for none.
  lastPracticeOn: string | null
  // Minutes studied in this subject from Monday to today, and on the same days last week.
  // Missing when the activity is not known, which skips the practice dropped check.
  minutesThisWeek?: number
  minutesLastWeek?: number
}

export interface NextWinGoal {
  id: string
  title: string
  createdOn: string
  deadline: string
  // 0 to 100, as shown on the goal card.
  progressPercent: number
}

export interface NextWinStreak {
  currentLength: number
  lastActiveOn: string | null
}

export interface NextWinSnapshot {
  // The moment the recommendation is made. Days and hours are read in South African time.
  now: Date
  // The learner's dates, or the WS12 exam calendar dates when the learner has not changed them.
  examDates: NextWinExamDate[]
  todayTasks: NextWinTask[]
  lesson: NextWinLesson
  subjects: NextWinSubject[]
  goals: NextWinGoal[]
  streak: NextWinStreak
}

export const nextWinRules = [
  'set_exam_date',
  'plan_today',
  'read_lesson',
  'read_preview',
  'subject_practice',
  'practice_dropped',
  'goal_behind',
  'keep_streak',
  'exam_soon',
  'next_task',
  'day_done',
] as const

export type NextWinRule = (typeof nextWinRules)[number]

export const nextWinRoutes = [
  '/app/profile',
  '/app/planner',
  '/app/journey',
  '/app/goals',
  '/app/progress',
] as const

export type NextWinRoute = (typeof nextWinRoutes)[number]

export const nextWinMessageKeys = [
  'nextWin.setExamDate.title',
  'nextWin.setExamDate.body',
  'nextWin.setExamDate.action',
  'nextWin.planToday.title',
  'nextWin.planToday.body',
  'nextWin.planToday.action',
  'nextWin.readLesson.title',
  'nextWin.readLesson.body',
  'nextWin.readLesson.action',
  'nextWin.readPreview.title',
  'nextWin.readPreview.body',
  'nextWin.readPreview.action',
  'nextWin.subjectPractice.title',
  'nextWin.subjectPractice.body',
  'nextWin.subjectPractice.action',
  'nextWin.practiceDropped.title',
  'nextWin.practiceDropped.body',
  'nextWin.practiceDropped.action',
  'nextWin.goalBehind.title',
  'nextWin.goalBehind.body',
  'nextWin.goalBehind.action',
  'nextWin.keepStreak.title',
  'nextWin.keepStreak.body',
  'nextWin.keepStreak.action',
  'nextWin.examSoon.title',
  'nextWin.examSoon.bodyTrial',
  'nextWin.examSoon.bodyTrialTomorrow',
  'nextWin.examSoon.bodyTrialToday',
  'nextWin.examSoon.bodyFinal',
  'nextWin.examSoon.bodyFinalTomorrow',
  'nextWin.examSoon.bodyFinalToday',
  'nextWin.examSoon.action',
  'nextWin.nextTask.title',
  'nextWin.nextTask.body',
  'nextWin.nextTask.action',
  'nextWin.dayDone.title',
  'nextWin.dayDone.body',
  'nextWin.dayDone.action',
] as const

export type NextWinMessageKey = (typeof nextWinMessageKeys)[number]

export interface NextWin {
  // Stable for the same situation, so the dashboard and the recommendations log can match it.
  id: string
  // The rule_code that chose this recommendation.
  rule: NextWinRule
  // Rule order from Product Bible 7.3: 1 is the most urgent.
  priority: number
  titleKey: NextWinMessageKey
  bodyKey: NextWinMessageKey
  actionKey: NextWinMessageKey
  params: Record<string, string | number>
  route: NextWinRoute
  // For subject rules, the subject to preselect when the action opens the Planner.
  subjectId?: string
}

interface LocalClock {
  today: string
  weekday: number
  hour: number
}

const weekdayNumbers: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
}

export function localClock(now: Date, timeZone: string = nextWinConfig.timeZone): LocalClock {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? ''
  return {
    today: `${part('year')}-${part('month')}-${part('day')}`,
    weekday: weekdayNumbers[part('weekday')] ?? 0,
    hour: Number(part('hour')),
  }
}

const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/

function dayNumber(date: string): number | null {
  const found = isoDay.exec(date)
  if (!found) return null
  const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])]
  const time = Date.UTC(year, month - 1, day)
  const check = new Date(time)
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null
  return time / 86_400_000
}

// Whole days from `from` to `to`; positive when `to` is later. Null when either date is invalid.
export function daysBetween(from: string, to: string): number | null {
  const start = dayNumber(from)
  const end = dayNumber(to)
  return start === null || end === null ? null : end - start
}

// Product Bible 3.9: the average of the most recent marks, else the current mark, else none.
export function subjectPercentage(
  subject: Pick<NextWinSubject, 'recentMarks' | 'currentMark'>,
  config: NextWinConfig = nextWinConfig,
): number | null {
  const marks = subject.recentMarks.slice(0, config.recentMarksCount)
  if (marks.length > 0) return marks.reduce((sum, mark) => sum + mark, 0) / marks.length
  return subject.currentMark
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

type Candidate = Omit<NextWin, 'priority'>

function setExamDate(snapshot: NextWinSnapshot): Candidate | null {
  const valid = snapshot.examDates.filter((exam) => dayNumber(exam.date) !== null)
  if (valid.length > 0) return null
  return {
    id: 'set_exam_date',
    rule: 'set_exam_date',
    titleKey: 'nextWin.setExamDate.title',
    bodyKey: 'nextWin.setExamDate.body',
    actionKey: 'nextWin.setExamDate.action',
    params: {},
    route: '/app/profile',
  }
}

function planToday(snapshot: NextWinSnapshot): Candidate | null {
  if (snapshot.todayTasks.length > 0) return null
  return {
    id: 'plan_today',
    rule: 'plan_today',
    titleKey: 'nextWin.planToday.title',
    bodyKey: 'nextWin.planToday.body',
    actionKey: 'nextWin.planToday.action',
    params: {},
    route: '/app/planner',
  }
}

function readLesson(
  snapshot: NextWinSnapshot,
  clock: LocalClock,
  config: NextWinConfig,
): Candidate | null {
  const { lesson } = snapshot
  if (lesson.season === 'pre') {
    if (lesson.previewOffered || lesson.previewRead) return null
    return {
      id: 'read_preview',
      rule: 'read_preview',
      titleKey: 'nextWin.readPreview.title',
      bodyKey: 'nextWin.readPreview.body',
      actionKey: 'nextWin.readPreview.action',
      params: {},
      route: '/app/journey',
    }
  }
  if (lesson.season !== 'in' || lesson.done) return null
  if (clock.weekday < config.lessonNudgeFromWeekday) return null
  return {
    id: `read_lesson:${lesson.week}`,
    rule: 'read_lesson',
    titleKey: 'nextWin.readLesson.title',
    bodyKey: 'nextWin.readLesson.body',
    actionKey: 'nextWin.readLesson.action',
    params: { week: lesson.week },
    route: '/app/journey',
  }
}

function subjectLink(subject: NextWinSubject): Pick<Candidate, 'subjectId'> {
  return subject.id ? { subjectId: subject.id } : {}
}

// True when an exam starts within the exam window, from today on.
function examIsClose(snapshot: NextWinSnapshot, clock: LocalClock, config: NextWinConfig) {
  return snapshot.examDates.some((exam) => {
    const days = daysBetween(clock.today, exam.date)
    return days !== null && days >= 0 && days <= config.examWindowDays
  })
}

// Rule 4: a weak area. A subject that needs attention (Product Bible 3.9) and has not been
// practised for a while; with an exam close, a shorter while. Failing that, the brief's example:
// a subject whose practice has dropped this week.
function subjectPractice(
  snapshot: NextWinSnapshot,
  clock: LocalClock,
  config: NextWinConfig,
): Candidate | null {
  return weakSubject(snapshot, clock, config) ?? practiceDropped(snapshot, clock, config)
}

function weakSubject(
  snapshot: NextWinSnapshot,
  clock: LocalClock,
  config: NextWinConfig,
): Candidate | null {
  const gapDays = examIsClose(snapshot, clock, config)
    ? config.examPracticeGapDays
    : config.practiceGapDays
  const needy = snapshot.subjects.flatMap((subject) => {
    const percentage = subjectPercentage(subject, config)
    if (percentage === null || subject.targetMark === null) return []
    const gap = subject.targetMark - percentage
    if (gap < config.attentionGapPoints) return []
    const idleDays =
      subject.lastPracticeOn === null ? null : daysBetween(subject.lastPracticeOn, clock.today)
    if (idleDays !== null && idleDays < gapDays) return []
    return [{ subject, percentage, gap, idleDays }]
  })
  // Ties: the biggest gap to target, then the longest without practice (never first), then code.
  needy.sort(
    (a, b) =>
      b.gap - a.gap ||
      (b.idleDays ?? Infinity) - (a.idleDays ?? Infinity) ||
      compareText(a.subject.code, b.subject.code),
  )
  const pick = needy[0]
  if (!pick) return null
  return {
    id: `subject_practice:${pick.subject.code}`,
    rule: 'subject_practice',
    titleKey: 'nextWin.subjectPractice.title',
    bodyKey: 'nextWin.subjectPractice.body',
    actionKey: 'nextWin.subjectPractice.action',
    params: {
      subject: pick.subject.name,
      minutes: config.practiceSessionMinutes,
      mark: Math.round(pick.percentage),
      target: pick.subject.targetMark as number,
      days: gapDays,
    },
    route: '/app/planner',
    ...subjectLink(pick.subject),
  }
}

function practiceDropped(
  snapshot: NextWinSnapshot,
  clock: LocalClock,
  config: NextWinConfig,
): Candidate | null {
  if (clock.weekday < config.droppedFromWeekday) return null
  const dropped = snapshot.subjects.flatMap((subject) => {
    const { minutesThisWeek: now, minutesLastWeek: before } = subject
    if (now === undefined || before === undefined) return []
    if (before < config.droppedMinLastWeekMinutes) return []
    if (now >= before * config.droppedShare) return []
    return [{ subject, drop: before - now }]
  })
  // Ties: the biggest drop in minutes, then the subject code.
  dropped.sort((a, b) => b.drop - a.drop || compareText(a.subject.code, b.subject.code))
  const pick = dropped[0]
  if (!pick) return null
  return {
    id: `practice_dropped:${pick.subject.code}`,
    rule: 'practice_dropped',
    titleKey: 'nextWin.practiceDropped.title',
    bodyKey: 'nextWin.practiceDropped.body',
    actionKey: 'nextWin.practiceDropped.action',
    params: {
      subject: pick.subject.name,
      minutes: config.practiceSessionMinutes,
      thisWeek: pick.subject.minutesThisWeek as number,
      lastWeek: pick.subject.minutesLastWeek as number,
    },
    route: '/app/planner',
    ...subjectLink(pick.subject),
  }
}

function goalBehind(
  snapshot: NextWinSnapshot,
  clock: LocalClock,
  config: NextWinConfig,
): Candidate | null {
  const behind = snapshot.goals.flatMap((goal) => {
    if (goal.progressPercent >= 100) return []
    const daysLeft = daysBetween(clock.today, goal.deadline)
    if (daysLeft === null || daysLeft < 0 || daysLeft > config.goalDeadlineWindowDays) return []
    const length = daysBetween(goal.createdOn, goal.deadline)
    const elapsed = daysBetween(goal.createdOn, clock.today)
    if (length === null || elapsed === null) return []
    // Expected progress grows in a straight line from the day the goal was set to its deadline.
    const expected = length <= 0 ? 100 : Math.min(100, Math.max(0, (elapsed / length) * 100))
    const shortfall = expected - goal.progressPercent
    return shortfall > 0 ? [{ goal, daysLeft, shortfall }] : []
  })
  // Ties: the nearest deadline, then the furthest behind, then id.
  behind.sort(
    (a, b) =>
      a.daysLeft - b.daysLeft || b.shortfall - a.shortfall || compareText(a.goal.id, b.goal.id),
  )
  const pick = behind[0]
  if (!pick) return null
  return {
    id: `goal_behind:${pick.goal.id}`,
    rule: 'goal_behind',
    titleKey: 'nextWin.goalBehind.title',
    bodyKey: 'nextWin.goalBehind.body',
    actionKey: 'nextWin.goalBehind.action',
    params: { goal: pick.goal.title, days: pick.daysLeft },
    route: '/app/goals',
  }
}

function keepStreak(
  snapshot: NextWinSnapshot,
  clock: LocalClock,
  config: NextWinConfig,
): Candidate | null {
  const { streak } = snapshot
  if (streak.currentLength < 1 || streak.lastActiveOn === null) return null
  if (daysBetween(streak.lastActiveOn, clock.today) !== 1) return null
  if (snapshot.todayTasks.some((task) => task.done)) return null
  if (clock.hour < config.streakRiskFromHour) return null
  return {
    id: 'keep_streak',
    rule: 'keep_streak',
    titleKey: 'nextWin.keepStreak.title',
    bodyKey: 'nextWin.keepStreak.body',
    actionKey: 'nextWin.keepStreak.action',
    params: { days: streak.currentLength },
    route: '/app/planner',
  }
}

const examBodies: Record<ExamKind, [NextWinMessageKey, NextWinMessageKey, NextWinMessageKey]> = {
  trial: [
    'nextWin.examSoon.bodyTrialToday',
    'nextWin.examSoon.bodyTrialTomorrow',
    'nextWin.examSoon.bodyTrial',
  ],
  final: [
    'nextWin.examSoon.bodyFinalToday',
    'nextWin.examSoon.bodyFinalTomorrow',
    'nextWin.examSoon.bodyFinal',
  ],
}

function examSoon(
  snapshot: NextWinSnapshot,
  clock: LocalClock,
  config: NextWinConfig,
): Candidate | null {
  const upcoming = snapshot.examDates.flatMap((exam) => {
    const days = daysBetween(clock.today, exam.date)
    return days !== null && days >= 0 && days <= config.examWindowDays ? [{ exam, days }] : []
  })
  // The nearest exam first; on the same day the trial comes before the final.
  upcoming.sort((a, b) => a.days - b.days || compareText(b.exam.kind, a.exam.kind))
  const pick = upcoming[0]
  if (!pick) return null
  const [today, tomorrow, later] = examBodies[pick.exam.kind]
  return {
    id: `exam_soon:${pick.exam.kind}`,
    rule: 'exam_soon',
    titleKey: 'nextWin.examSoon.title',
    bodyKey: pick.days === 0 ? today : pick.days === 1 ? tomorrow : later,
    actionKey: 'nextWin.examSoon.action',
    params: { days: pick.days },
    route: '/app/planner',
  }
}

function nextTask(snapshot: NextWinSnapshot): Candidate {
  const open = snapshot.todayTasks
    .map((task, index) => ({ task, index }))
    .filter(({ task }) => !task.done)
  // Earliest start time first, untimed tasks after timed ones, then the order the plan gives.
  open.sort(
    (a, b) =>
      compareText(a.task.startsAt ?? '99:99', b.task.startsAt ?? '99:99') || a.index - b.index,
  )
  const pick = open[0]
  if (!pick) {
    return {
      id: 'day_done',
      rule: 'day_done',
      titleKey: 'nextWin.dayDone.title',
      bodyKey: 'nextWin.dayDone.body',
      actionKey: 'nextWin.dayDone.action',
      params: {},
      route: '/app/progress',
    }
  }
  return {
    id: `next_task:${pick.task.id}`,
    rule: 'next_task',
    titleKey: 'nextWin.nextTask.title',
    bodyKey: 'nextWin.nextTask.body',
    actionKey: 'nextWin.nextTask.action',
    params: { task: pick.task.label },
    route: '/app/planner',
  }
}

// Rules in Product Bible 7.3 order; the first one that applies wins.
export function recommendNextWin(
  snapshot: NextWinSnapshot,
  config: NextWinConfig = nextWinConfig,
): NextWin {
  const clock = localClock(snapshot.now, config.timeZone)
  const rules: (() => Candidate | null)[] = [
    () => setExamDate(snapshot),
    () => planToday(snapshot),
    () => readLesson(snapshot, clock, config),
    () => subjectPractice(snapshot, clock, config),
    () => goalBehind(snapshot, clock, config),
    () => keepStreak(snapshot, clock, config),
    () => examSoon(snapshot, clock, config),
  ]
  for (const [index, rule] of rules.entries()) {
    const candidate = rule()
    if (candidate) return { ...candidate, priority: index + 1 }
  }
  return { ...nextTask(snapshot), priority: rules.length + 1 }
}
