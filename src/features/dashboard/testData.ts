import type { DashboardSummary, StudyTask } from '../../data/dashboard'

export function summary(overrides: Partial<DashboardSummary> = {}): DashboardSummary {
  return {
    today: '2026-11-30',
    nextExam: { kind: 'trial', on: '2027-08-23', days: 266 },
    finalExam: { kind: 'final', on: '2027-10-25', days: 329 },
    streak: {
      current: 4,
      longest: 9,
      lastActiveOn: '2026-11-29',
      week: [false, false, false, false, false, false, false],
    },
    tasksToday: 2,
    tasksDoneToday: 0,
    unreadNotifications: 0,
    ...overrides,
  }
}

export function task(overrides: Partial<StudyTask> = {}): StudyTask {
  return {
    id: 'task-1',
    title: 'Past paper',
    dueOn: '2026-11-30',
    subjectId: 'demo-subject-math',
    startTime: '09:00',
    endTime: '10:30',
    completedAt: null,
    ...overrides,
  }
}
