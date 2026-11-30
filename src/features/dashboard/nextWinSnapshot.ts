import type { DashboardSummary, StudyTask } from '../../data/dashboard'
import type { SubjectSummary } from '../../data/learner'
import type { Language } from '../../domain/language'
import type { NextWinExamDate, NextWinSnapshot } from '../../domain/nextWin'

interface SnapshotInput {
  now: Date
  summary: DashboardSummary
  tasks: StudyTask[]
  subjects: SubjectSummary[]
  language: Language
  // Formats "Mathematics: past paper" in the learner's language.
  taskLabel: (subject: string, task: string) => string
}

// What the Dashboard knows today. Lessons, marks and goals arrive in later sprints, so they
// are passed as empty and the rules that need them are skipped.
export function buildNextWinSnapshot({
  now,
  summary,
  tasks,
  subjects,
  language,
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
    subjects: subjects.map((subject) => ({
      code: subject.code,
      name: subject.name[language],
      targetMark: subject.targetMark,
      currentMark: null,
      recentMarks: [],
      lastPracticeOn: null,
    })),
    goals: [],
    streak: {
      currentLength: summary.streak.current,
      lastActiveOn: summary.streak.lastActiveOn,
    },
  }
}
