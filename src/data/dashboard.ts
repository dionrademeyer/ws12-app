import type { Language } from '../domain/language'

export type ExamKind = 'trial' | 'final'

export interface UpcomingExam {
  kind: ExamKind
  // A South African calendar day, YYYY-MM-DD.
  on: string
  // Whole days from today; the exam day itself is 0.
  days: number
}

export interface StreakSummary {
  // 0 once the last active day is before yesterday.
  current: number
  longest: number
  lastActiveOn: string | null
  // Monday to Sunday of this week, true on days with study activity.
  week: boolean[]
}

export interface DashboardSummary {
  // Today in South Africa, YYYY-MM-DD. Today's tasks are the ones due on this day.
  today: string
  // The earliest trial or final from today on, or null when no date is set or all have passed.
  nextExam: UpcomingExam | null
  // The next final, for the "Finals in N days" line.
  finalExam: UpcomingExam | null
  streak: StreakSummary
  tasksToday: number
  tasksDoneToday: number
  unreadNotifications: number
}

export interface StudyTask {
  id: string
  title: string
  dueOn: string
  subjectId: string | null
  // HH:MM, or null when the task has no time.
  startTime: string | null
  endTime: string | null
  completedAt: string | null
}

export interface StudyTaskInput {
  title: string
  subjectId: string | null
  startTime: string | null
  endTime: string | null
}

export interface TaskCompletion {
  taskId: string
  completedAt: string | null
  streak: Omit<StreakSummary, 'week'>
  // 3, 5, 7, 14, 30, 60 or 100 when this tick reached that streak, else null.
  milestone: number | null
  tasksToday: number
  tasksDoneToday: number
}

export interface TipOfTheDay {
  id: string
  text: string
  // The language of the text. English for an Afrikaans learner while no Afrikaans tip exists.
  language: Language
  contentId: string | null
}

export interface AppNotification {
  id: string
  type: string
  // An i18n key; unknown keys fall back to a general title.
  titleKey: string
  params: Record<string, string | number>
  // A path inside the app, or null.
  link: string | null
  readAt: string | null
  createdAt: string
}

export interface DashboardRepository {
  getDashboardSummary(): Promise<DashboardSummary>
  listTasks(dueOn: string): Promise<StudyTask[]>
  addTask(dueOn: string, input: StudyTaskInput): Promise<StudyTask>
  updateTask(taskId: string, input: StudyTaskInput): Promise<StudyTask>
  deleteTask(taskId: string): Promise<void>
  // The only way to tick or untick a task.
  completeTask(taskId: string, done: boolean): Promise<TaskCompletion>
  // The database answers in the language saved to the account, which the app keeps in step
  // with the screen language; the demo uses the language passed in.
  getTipOfTheDay(language: Language): Promise<TipOfTheDay | null>
}

export interface NotificationRepository {
  getUnreadNotificationCount(): Promise<number>
  listNotifications(): Promise<AppNotification[]>
  markNotificationRead(notificationId: string): Promise<void>
  markAllNotificationsRead(): Promise<number>
}

export const streakMilestones = [3, 5, 7, 14, 30, 60, 100] as const

// "13:05:00" from the database becomes "13:05".
export function shortTime(value: string | null | undefined): string | null {
  if (!value) return null
  const found = /^(\d{2}):(\d{2})/.exec(value)
  return found ? `${found[1]}:${found[2]}` : null
}
