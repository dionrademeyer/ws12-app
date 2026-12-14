import type { StudyTask } from '../data/dashboard'
import { AppError } from '../data/errors'
import type { LearnerProfile } from '../data/learner'
import type { GoalRepository, PlannerRepository } from '../data/productivity'
import {
  markKinds,
  type AnalyticsRepository,
  type DayMinutes,
  type ParentSummaryRepository,
  type ParentWeeklySummary,
  type ProgressRepository,
  type ProgressSubject,
  type ProgressSummary,
  type SubjectMarkInput,
} from '../data/progress'
import { daysBetween, localClock } from '../domain/nextWin'
import { isPlannerActivityKey } from '../domain/planner'
import { addDays, isDay, minutesOfDay, saDay } from '../domain/saTime'
import type { DemoStreak } from './demoStreak'
import { demoMarks, type DemoMark } from './thabo'

interface Activity {
  on: string
  minutes: number
  subjectId: string | null
}

interface DemoProgressSources {
  now: () => Date
  streak: DemoStreak
  profile: () => LearnerProfile
  tasks: () => StudyTask[]
  productivity: GoalRepository & PlannerRepository
}

function taskMinutes(task: StudyTask): number {
  const start = task.startTime ? minutesOfDay(task.startTime) : null
  const end = task.endTime ? minutesOfDay(task.endTime) : null
  return start !== null && end !== null && end > start ? Math.min(720, end - start) : 0
}

function daysFrom(start: string, count: number, activity: Activity[]): DayMinutes[] {
  return Array.from({ length: count }, (_, index) => {
    const on = addDays(start, index)
    const minutes = activity
      .filter((entry) => entry.on === on)
      .reduce((sum, entry) => sum + entry.minutes, 0)
    return { on, minutes }
  })
}

function between(day: string, from: string, to: string): boolean {
  return day >= from && day <= to
}

// Progress, marks and the parent summary for the demo learner, worked out from the same
// in-memory tasks, sessions and goals the other demo screens use, so every screen agrees.
// Analytics are never recorded in the demo.
export function createDemoProgress({
  now,
  streak,
  profile,
  tasks,
  productivity,
}: DemoProgressSources): ProgressRepository & AnalyticsRepository & ParentSummaryRepository {
  const openedOn = localClock(now()).today
  let marks: DemoMark[] = demoMarks(openedOn)
  let markCount = marks.length

  function clock() {
    const { today, weekday } = localClock(now())
    const monday = addDays(today, 1 - weekday)
    const monthStart = `${today.slice(0, 8)}01`
    const nextMonth = new Date(`${monthStart}T12:00:00Z`)
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
    const monthEnd = addDays(nextMonth.toISOString().slice(0, 10), -1)
    return { today, monday, monthStart, monthEnd }
  }

  async function sessionsAround(from: string, to: string) {
    return productivity.listSessions(from, to)
  }

  async function activityBetween(from: string, to: string): Promise<Activity[]> {
    const sessions = await sessionsAround(addDays(from, -1), addDays(to, 1))
    const fromSessions = sessions.flatMap((session) =>
      session.completedAt
        ? [
            {
              on: saDay(session.completedAt),
              minutes: session.durationMinutes,
              subjectId: session.subjectId,
            },
          ]
        : [],
    )
    const fromTasks = tasks().flatMap((task) =>
      task.completedAt
        ? [{ on: saDay(task.completedAt), minutes: taskMinutes(task), subjectId: task.subjectId }]
        : [],
    )
    return [...fromSessions, ...fromTasks].filter((entry) => between(entry.on, from, to))
  }

  async function getProgress(): Promise<ProgressSummary> {
    const { today, monday, monthStart, monthEnd } = clock()
    // The planner lists at most 92 days at a time; demo sessions are all recent.
    const since = addDays(today, -50)
    const activity = await activityBetween(since < monthStart ? since : monthStart, monthEnd)
    const weekSessions = (await sessionsAround(monday, addDays(monday, 6))).filter(
      (session) => session.status !== 'proposed',
    )
    const weekTasks = tasks().filter((task) => between(task.dueOn, monday, addDays(monday, 6)))
    const goals = await productivity.listGoals()
    const summary = streak.summary()
    const sum = (entries: Activity[]) => entries.reduce((total, entry) => total + entry.minutes, 0)
    const lastWeekEnd = addDays(today, -7)

    const subjects: ProgressSubject[] = profile().subjects.map((subject) => {
      const own = activity.filter((entry) => entry.subjectId === subject.id)
      const subjectMarks = marks
        .filter((mark) => mark.subjectId === subject.id)
        .sort((a, b) => (a.recordedOn < b.recordedOn ? 1 : a.recordedOn > b.recordedOn ? -1 : 0))
      return {
        subjectId: subject.id,
        targetMark: subject.targetMark,
        currentMark: null,
        recentMarks: subjectMarks.slice(0, 3).map((mark) => mark.mark),
        markCount: subjectMarks.length,
        lastPracticeOn:
          own
            .map((entry) => entry.on)
            .sort()
            .at(-1) ?? null,
        minutesThisWeek: sum(own.filter((entry) => between(entry.on, monday, today))),
        minutesLastWeek: sum(
          own.filter((entry) => between(entry.on, addDays(monday, -7), lastWeekEnd)),
        ),
      }
    })

    const monthActivity = activity.filter((entry) => between(entry.on, monthStart, monthEnd))
    return {
      today,
      weekStart: monday,
      monthStart,
      hasActivity: activity.length > 0 || summary.lastActiveOn !== null,
      week: {
        tasksPlanned: weekTasks.length,
        tasksDone: weekTasks.filter((task) => task.completedAt).length,
        sessionsPlanned: weekSessions.length,
        sessionsDone: weekSessions.filter((session) => session.status === 'completed').length,
        minutes: sum(activity.filter((entry) => between(entry.on, monday, addDays(monday, 6)))),
      },
      weekDays: daysFrom(monday, 7, activity),
      monthDays: daysFrom(monthStart, (daysBetween(monthStart, monthEnd) ?? 0) + 1, activity),
      month: {
        minutes: sum(monthActivity),
        studyDays: new Set(monthActivity.map((entry) => entry.on)).size,
      },
      streak: { current: summary.current, longest: summary.longest },
      subjects,
      goals: {
        active: goals.filter((goal) => goal.status === 'active').length,
        completed: goals.filter((goal) => goal.status === 'completed').length,
      },
      lessons: { completed: 0, total: 52 },
      assessments: [],
    }
  }

  async function addSubjectMark(input: SubjectMarkInput): Promise<void> {
    const today = clock().today
    const age = isDay(input.recordedOn) ? daysBetween(input.recordedOn, today) : null
    if (
      !profile().subjects.some((subject) => subject.id === input.subjectId) ||
      !Number.isFinite(input.mark) ||
      input.mark < 0 ||
      input.mark > 100 ||
      !(markKinds as readonly string[]).includes(input.kind) ||
      age === null ||
      age < 0 ||
      age > 730
    ) {
      throw new AppError('invalid_input')
    }
    markCount += 1
    marks = [
      // Newest first, like the database: a new mark on the same day goes before older ones.
      { id: `demo-mark-${markCount}`, ...input },
      ...marks,
    ]
  }

  // The demo's sample child for a future Parent home: Thabo's own week, in summary fields only.
  async function getParentWeeklySummary(
    learnerId: string,
    weekStart: string | null = null,
  ): Promise<ParentWeeklySummary> {
    if (learnerId !== profile().id) throw new AppError('not_allowed')
    const { today, monday: thisMonday } = clock()
    const monday = weekStart ?? thisMonday
    const back = isDay(monday) ? daysBetween(monday, thisMonday) : null
    if (back === null || back < 0 || back > 84 || back % 7 !== 0) {
      throw new AppError('invalid_input')
    }
    const sunday = addDays(monday, 6)
    const activity = await activityBetween(monday, sunday)
    const sessions = (await sessionsAround(addDays(monday, -1), addDays(sunday, 1))).filter(
      (session) => session.completedAt && between(saDay(session.completedAt), monday, sunday),
    )
    const exam = (['trial', 'final'] as const)
      .flatMap((kind) => {
        const on = profile().examDates[kind]
        const days = on ? daysBetween(today, on) : null
        return days !== null && days >= 0 ? [{ kind, days }] : []
      })
      .sort((a, b) => a.days - b.days)[0]
    const subjectMinutes = profile()
      .subjects.map((subject) => ({
        subjectId: subject.id,
        name: { ...subject.name },
        minutes: activity
          .filter((entry) => entry.subjectId === subject.id)
          .reduce((sum, entry) => sum + entry.minutes, 0),
      }))
      .filter((subject) => subject.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes)
    const activityCounts = new Map<string, number>()
    for (const session of sessions) {
      if (isPlannerActivityKey(session.activity)) {
        activityCounts.set(session.activity, (activityCounts.get(session.activity) ?? 0) + 1)
      }
    }

    return {
      learnerId,
      firstName: profile().firstName,
      weekStart: monday,
      weekEnd: sunday,
      complete: sunday < today,
      studyDays: Array.from({ length: 7 }, (_, index) =>
        activity.some((entry) => entry.on === addDays(monday, index)),
      ),
      minutes: activity.reduce((sum, entry) => sum + entry.minutes, 0),
      tasksDone: tasks().filter(
        (task) => task.completedAt && between(saDay(task.completedAt), monday, sunday),
      ).length,
      sessionsDone: sessions.length,
      lessonsCompleted: 0,
      currentStreak: streak.summary().current,
      nextExam: exam ?? null,
      subjects: subjectMinutes,
      activities: [...activityCounts]
        .map(([key, count]) => ({ key, count }))
        .sort((a, b) => (a.key < b.key ? -1 : 1)),
      assessmentsCompleted: 0,
      sharedResults: [],
    }
  }

  return {
    getProgress,
    addSubjectMark,
    trackEvent: async () => undefined,
    getParentWeeklySummary,
  }
}
