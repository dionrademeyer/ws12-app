import {
  streakMilestones,
  type DashboardSummary,
  type StudyTask,
  type StudyTaskInput,
  type UpcomingExam,
} from '../data/dashboard'
import { AppError } from '../data/errors'
import type { LearnerProfile, LearnerRepository } from '../data/learner'
import { daysBetween, localClock } from '../domain/nextWin'
import {
  addDays,
  demoAccountState,
  demoActivityDays,
  demoConsentRequest,
  demoFamily,
  demoLearner,
  demoLibrary,
  demoLongestStreak,
  demoNotifications,
  demoSchools,
  demoSubjects,
  demoTasks,
  demoTip,
} from './thabo'

const demoInviteCode = 'DEMO2345'

function upcoming(profile: LearnerProfile, today: string): UpcomingExam[] {
  return (['trial', 'final'] as const)
    .flatMap((kind) => {
      const on = profile.examDates[kind]
      const days = on ? daysBetween(today, on) : null
      return on && days !== null && days >= 0 ? [{ kind, on, days }] : []
    })
    .sort((a, b) => a.days - b.days)
}

// The run of active days that ends today, or yesterday when today has no activity yet.
function currentStreak(active: Set<string>, today: string): number {
  let day = active.has(today) ? today : addDays(today, -1)
  let length = 0
  while (active.has(day)) {
    length += 1
    day = addDays(day, -1)
  }
  return length
}

function lastActive(active: Set<string>): string | null {
  return [...active].sort().at(-1) ?? null
}

function cleanTask(input: StudyTaskInput) {
  if (!input.title.trim() || input.title.trim().length > 200) throw new AppError('invalid_input')
  if (input.startTime && input.endTime && input.endTime <= input.startTime) {
    throw new AppError('invalid_input')
  }
  return {
    title: input.title.trim(),
    subjectId: input.subjectId,
    startTime: input.startTime,
    endTime: input.startTime ? input.endTime : null,
  }
}

// Serves every screen with the sample learner. Edits live in memory for this visit only,
// so nothing is ever written to real learner tables.
export function createDemoRepository(now: () => Date = () => new Date()): LearnerRepository {
  let profile: LearnerProfile = structuredClone(demoLearner)
  let family = structuredClone(demoFamily)
  const openedOn = localClock(now()).today
  let tasks: StudyTask[] = demoTasks(openedOn)
  const activity = new Set(demoActivityDays(openedOn))
  // Which day each task was ticked, so an untick on the same day removes that day's activity.
  const tickedOn = new Map<string, string>()
  // The last milestone celebrated and the first day of its run, as complete_study_task keeps
  // them, so an untick and a tick again cannot replay the celebration.
  let celebrated: { milestone: number; runStart: string } | null = null
  let longest = demoLongestStreak
  let notifications = demoNotifications(
    openedOn,
    upcoming(demoLearner, openedOn).find((exam) => exam.kind === 'trial')?.days ?? null,
  )
  let taskCount = tasks.length

  const today = () => localClock(now()).today

  function counts(day: string) {
    const due = tasks.filter((task) => task.dueOn === day)
    return {
      tasksToday: due.length,
      tasksDoneToday: due.filter((task) => task.completedAt).length,
    }
  }

  function findTask(taskId: string): StudyTask {
    const task = tasks.find((entry) => entry.id === taskId)
    if (!task) throw new AppError('not_found')
    return task
  }

  function summary(): DashboardSummary {
    const day = today()
    const exams = upcoming(profile, day)
    const weekday = localClock(now()).weekday
    const monday = addDays(day, 1 - weekday)
    return {
      today: day,
      nextExam: exams[0] ?? null,
      finalExam: exams.find((exam) => exam.kind === 'final') ?? null,
      streak: {
        current: currentStreak(activity, day),
        longest,
        lastActiveOn: lastActive(activity),
        week: Array.from({ length: 7 }, (_, index) => activity.has(addDays(monday, index))),
      },
      ...counts(day),
      unreadNotifications: notifications.filter((entry) => !entry.readAt).length,
    }
  }

  return {
    isDemo: true,

    getAccountState: async () => structuredClone(demoAccountState),
    declareAge: async () => undefined,
    claimParentRole: async () => undefined,
    claimEntitlements: async () => 0,
    setLanguage: async () => undefined,

    getProfile: async () => structuredClone(profile),

    async updateProfile(update) {
      const school = demoSchools.find((entry) => entry.id === update.schoolId) ?? null
      profile = {
        ...profile,
        firstName: update.firstName,
        grade: update.grade,
        province: update.province,
        school: update.schoolNameOther ? null : school,
        schoolNameOther: update.schoolNameOther,
        examDates: { ...update.examDates },
        subjects: update.subjects.flatMap(({ code, targetMark }) => {
          const found = demoSubjects.find((entry) => entry.code === code)
          return found ? [{ ...found, targetMark }] : []
        }),
      }
      return structuredClone(profile)
    },

    listSubjects: async () => structuredClone(demoSubjects),

    async searchSchools(query, province) {
      const needle = query.trim().toLowerCase()
      return demoSchools.filter(
        (school) =>
          (!province || school.province === province) &&
          (!needle || school.name.toLowerCase().includes(needle)),
      )
    },

    getExamCalendar: async () => ({ ...demoLearner.examDates }),
    saveOnboarding: async () => undefined,

    requestConsent: async () => ({ consentId: 'demo-consent-request', sent: false }),
    getConsentRequest: async () => ({ ...demoConsentRequest }),
    giveConsent: async () => undefined,
    declineConsent: async () => undefined,
    async withdrawConsent(consentId) {
      family = family.filter((link) => link.consentId !== consentId)
    },

    getLibrary: async () => structuredClone(demoLibrary),
    async getDownloadLink() {
      throw new AppError('demo_unavailable')
    },

    getFamily: async () => structuredClone(family),
    createInvite: async () => ({
      code: demoInviteCode,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }),
    async redeemInvite() {
      throw new AppError('demo_unavailable')
    },
    async acceptLink(linkId) {
      family = family.map((link) =>
        link.linkId === linkId ? { ...link, status: 'active', waitingOnMe: false } : link,
      )
    },
    async removeLink(linkId) {
      family = family.filter((link) => link.linkId !== linkId)
    },

    getDashboardSummary: async () => summary(),

    listTasks: async (dueOn) => structuredClone(tasks.filter((task) => task.dueOn === dueOn)),

    async addTask(dueOn, input) {
      taskCount += 1
      const task: StudyTask = {
        id: `demo-task-${taskCount}`,
        dueOn,
        completedAt: null,
        ...cleanTask(input),
      }
      tasks = [...tasks, task]
      return structuredClone(task)
    },

    async updateTask(taskId, input) {
      const updated = { ...findTask(taskId), ...cleanTask(input) }
      tasks = tasks.map((task) => (task.id === taskId ? updated : task))
      return structuredClone(updated)
    },

    async deleteTask(taskId) {
      findTask(taskId)
      tasks = tasks.filter((task) => task.id !== taskId)
    },

    async completeTask(taskId, done) {
      const task = findTask(taskId)
      const day = today()
      let milestone: number | null = null
      if (done && !task.completedAt) {
        activity.add(day)
        tickedOn.set(taskId, day)
        const after = currentStreak(activity, day)
        longest = Math.max(longest, after)
        const runStart = addDays(day, 1 - after)
        const reached = streakMilestones.find((mark) => mark === after)
        const alreadyCelebrated =
          celebrated !== null &&
          celebrated.runStart === runStart &&
          reached !== undefined &&
          celebrated.milestone >= reached
        if (reached && !alreadyCelebrated) {
          milestone = reached
          celebrated = { milestone: reached, runStart }
        }
        task.completedAt = now().toISOString()
      } else if (!done && task.completedAt) {
        if (tickedOn.get(taskId) !== day) throw new AppError('not_allowed')
        tickedOn.delete(taskId)
        task.completedAt = null
        if (![...tickedOn.values()].includes(day)) activity.delete(day)
      }
      const current = summary()
      return {
        taskId,
        completedAt: task.completedAt,
        streak: {
          current: current.streak.current,
          longest: current.streak.longest,
          lastActiveOn: current.streak.lastActiveOn,
        },
        milestone,
        tasksToday: current.tasksToday,
        tasksDoneToday: current.tasksDoneToday,
      }
    },

    getTipOfTheDay: async (language) => ({
      id: demoTip.id,
      text: demoTip.text[language],
      language,
      contentId: null,
    }),

    getUnreadNotificationCount: async () => notifications.filter((entry) => !entry.readAt).length,
    listNotifications: async () => structuredClone(notifications),

    async markNotificationRead(notificationId) {
      if (!notifications.some((entry) => entry.id === notificationId)) {
        throw new AppError('not_found')
      }
      const readAt = now().toISOString()
      notifications = notifications.map((entry) =>
        entry.id === notificationId && !entry.readAt ? { ...entry, readAt } : entry,
      )
    },

    async markAllNotificationsRead() {
      const readAt = now().toISOString()
      const changed = notifications.filter((entry) => !entry.readAt).length
      notifications = notifications.map((entry) => (entry.readAt ? entry : { ...entry, readAt }))
      return changed
    },
  }
}
