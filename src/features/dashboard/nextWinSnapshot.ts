import type { DashboardSummary, StudyTask } from '../../data/dashboard'
import type { SubjectSummary } from '../../data/learner'
import type { ProgressSummary } from '../../data/progress'
import { goalProgress, type Goal } from '../../domain/goals'
import type { Language } from '../../domain/language'
import type { NextWinExamDate, NextWinGoal, NextWinSnapshot } from '../../domain/nextWin'

interface SnapshotInput {
  now: Date
  summary: DashboardSummary
  tasks: StudyTask[]
  subjects: SubjectSummary[]
  language: Language
  // Marks, activity per subject and goals (Your Next Win v2). Null when they could not be
  // loaded, so the rules that need them are skipped rather than the card failing.
  progress: ProgressSummary | null
  goals: Goal[] | null
  // Formats "Mathematics: past paper" in the learner's language.
  taskLabel: (subject: string, task: string) => string
}

// Active goals with a deadline, a target and the day they were set, as Your Next Win reads them.
function nextWinGoals(goals: Goal[]): NextWinGoal[] {
  return goals.flatMap((goal) => {
    const percent = goalProgress(goal).percent
    if (goal.status !== 'active' || !goal.deadline || !goal.createdOn || percent === null) return []
    return [
      {
        id: goal.id,
        title: goal.title,
        createdOn: goal.createdOn,
        deadline: goal.deadline,
        progressPercent: percent,
      },
    ]
  })
}

// What the Dashboard knows today. Lessons arrive once the unlock rule is agreed, so the lesson
// rule is skipped for now.
export function buildNextWinSnapshot({
  now,
  summary,
  tasks,
  subjects,
  language,
  progress,
  goals,
  taskLabel,
}: SnapshotInput): NextWinSnapshot {
  const examDates: NextWinExamDate[] = [summary.nextExam, summary.finalExam].flatMap((exam) =>
    exam ? [{ kind: exam.kind, date: exam.on }] : [],
  )
  const unique = examDates.filter(
    (exam, index) => examDates.findIndex((other) => other.kind === exam.kind) === index,
  )
  const subjectName = (id: string | null) =>
    subjects.find((subject) => subject.id === id)?.name[language] ?? null

  return {
    now,
    examDates: unique,
    todayTasks: tasks.map((task) => {
      const subject = subjectName(task.subjectId)
      return {
        id: task.id,
        label: subject ? taskLabel(subject, task.title) : task.title,
        done: task.completedAt !== null,
        startsAt: task.startTime,
      }
    }),
    lesson: { season: 'none' },
    subjects: subjects.map((subject) => {
      const known = progress?.subjects.find((entry) => entry.subjectId === subject.id)
      return {
        id: subject.id,
        code: subject.code,
        name: subject.name[language],
        targetMark: subject.targetMark,
        currentMark: known?.currentMark ?? null,
        recentMarks: known?.recentMarks ?? [],
        lastPracticeOn: known?.lastPracticeOn ?? null,
        ...(known
          ? { minutesThisWeek: known.minutesThisWeek, minutesLastWeek: known.minutesLastWeek }
          : {}),
      }
    }),
    goals: goals ? nextWinGoals(goals) : [],
    streak: {
      currentLength: summary.streak.current,
      lastActiveOn: summary.streak.lastActiveOn,
    },
  }
}
