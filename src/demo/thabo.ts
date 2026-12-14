import type { AppNotification, StudyTask } from '../data/dashboard'
import type { StudyPreferences, StudySession } from '../data/productivity'
import type { MarkKind } from '../data/progress'
import type { Goal } from '../domain/goals'
import type {
  AccountState,
  FamilyLink,
  LearnerProfile,
  LibraryItem,
  SchoolOption,
  SubjectOption,
} from '../data/learner'

// Sample data for demo mode (Product Bible 3.23). Shown only with the demo banner and never
// written to real learner tables. Every name here is a sample, not a real person or school.

export const demoSubjects: SubjectOption[] = [
  { id: 'demo-subject-acc', code: 'ACC', name: { en: 'Accounting', af: 'Rekeningkunde' } },
  {
    id: 'demo-subject-afhl',
    code: 'AFHL',
    name: { en: 'Afrikaans Home Language', af: 'Afrikaans Huistaal' },
  },
  { id: 'demo-subject-bus', code: 'BUS', name: { en: 'Business Studies', af: 'Besigheidstudies' } },
  {
    id: 'demo-subject-enfal',
    code: 'ENFAL',
    name: { en: 'English First Additional Language', af: 'Engels Eerste Addisionele Taal' },
  },
  {
    id: 'demo-subject-enhl',
    code: 'ENHL',
    name: { en: 'English Home Language', af: 'Engels Huistaal' },
  },
  { id: 'demo-subject-geo', code: 'GEO', name: { en: 'Geography', af: 'Geografie' } },
  { id: 'demo-subject-hist', code: 'HIST', name: { en: 'History', af: 'Geskiedenis' } },
  { id: 'demo-subject-lfsc', code: 'LFSC', name: { en: 'Life Sciences', af: 'Lewenswetenskappe' } },
  { id: 'demo-subject-lo', code: 'LO', name: { en: 'Life Orientation', af: 'Lewensoriëntering' } },
  {
    id: 'demo-subject-mlit',
    code: 'MLIT',
    name: { en: 'Mathematical Literacy', af: 'Wiskundige Geletterdheid' },
  },
  { id: 'demo-subject-math', code: 'MATH', name: { en: 'Mathematics', af: 'Wiskunde' } },
  {
    id: 'demo-subject-phsc',
    code: 'PHSC',
    name: { en: 'Physical Sciences', af: 'Fisiese Wetenskappe' },
  },
]

export const demoSchools: SchoolOption[] = [
  { id: 'demo-school-1', name: 'Demo High School', province: 'GP' },
  { id: 'demo-school-2', name: 'Sample Secondary School', province: 'GP' },
  { id: 'demo-school-3', name: 'Example College', province: 'WC' },
]

function subject(code: string, targetMark: number | null) {
  const found = demoSubjects.find((entry) => entry.code === code)
  if (!found) throw new Error(`Unknown demo subject ${code}`)
  return { ...found, targetMark }
}

export const demoLearner: LearnerProfile = {
  id: 'demo-thabo-mokoena',
  firstName: 'Thabo',
  lastName: 'Mokoena',
  grade: 12,
  province: 'GP',
  school: demoSchools[0] ?? null,
  schoolNameOther: null,
  isDemo: true,
  subjects: [subject('MATH', 70), subject('PHSC', 65), subject('ENHL', 75), subject('LO', null)],
  examDates: { trial: '2027-08-23', final: '2027-10-25' },
}

export const demoAccountState: AccountState = {
  isAdult: false,
  consentStatus: 'given',
  roles: ['learner'],
  onboardingStep: 5,
  onboarded: true,
  language: 'en',
}

export const demoFamily: FamilyLink[] = [
  {
    linkId: 'demo-link-nomsa',
    otherUserId: 'demo-parent-nomsa',
    otherFirstName: 'Nomsa',
    relation: 'parent',
    status: 'active',
    waitingOnMe: false,
    consentId: null,
  },
]

export const demoLibrary: LibraryItem[] = [
  {
    fileId: 'demo-book-en',
    kind: 'book',
    language: 'en',
    title: { en: 'Winning Strategies for Grade 12', af: 'Winning Strategies for Grade 12' },
    sizeBytes: 8_400_000,
    minTier: 'r99',
    unlocked: true,
  },
  {
    fileId: 'demo-book-af',
    kind: 'book',
    language: 'af',
    title: { en: 'Wenner Strategieë vir Graad 12', af: 'Wenner Strategieë vir Graad 12' },
    sizeBytes: 8_700_000,
    minTier: 'r99',
    unlocked: true,
  },
  {
    fileId: 'demo-planner-week',
    kind: 'planner',
    language: 'en',
    title: { en: 'Demo weekly study planner', af: 'Demo weeklikse studiebeplanner' },
    sizeBytes: 420_000,
    minTier: 'free',
    unlocked: true,
  },
  {
    fileId: 'demo-bonus-locked',
    kind: 'bonus',
    language: 'en',
    title: { en: 'Demo bonus file', af: 'Demo bonuslêer' },
    sizeBytes: 1_200_000,
    minTier: 'r199',
    unlocked: false,
  },
]

export const demoConsentRequest = {
  learnerFirstName: 'Thabo',
  requestedAt: '2026-11-20T08:00:00Z',
  expiresAt: '2026-12-20T08:00:00Z',
  status: 'pending',
}

// Dashboard sample data. Dates are worked out from the day the demo is opened, so the
// countdown, streak and plan always look current.

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

function subjectId(code: string): string {
  return subject(code, null).id
}

export function demoTasks(today: string): StudyTask[] {
  const task = (
    id: string,
    code: string | null,
    title: string,
    startTime: string | null,
    endTime: string | null,
  ): StudyTask => ({
    id,
    title,
    dueOn: today,
    subjectId: code ? subjectId(code) : null,
    startTime,
    endTime,
    completedAt: null,
  })
  return [
    task('demo-task-1', 'MATH', 'Past paper, questions 1 to 3', '09:00', '10:30'),
    task('demo-task-2', 'PHSC', 'Summarise my notes', '14:00', '15:00'),
    task('demo-task-3', 'ENHL', 'Read and annotate one poem', '16:00', '16:45'),
    task('demo-task-4', null, "Plan tomorrow's study", null, null),
  ]
}

// Thabo studied on each of the four days before today, so ticking a task today reaches the
// five day milestone in the demo.
export function demoActivityDays(today: string): string[] {
  return [1, 2, 3, 4].map((daysAgo) => addDays(today, -daysAgo))
}

export const demoLongestStreak = 9

// Clearly a placeholder: tip text comes only from approved WS12 tips, never from the demo.
export const demoTip = {
  id: 'demo-tip',
  text: {
    en: 'Sample tip for the demo. Approved Tips of the Day from the WS12 team appear here.',
    af: 'Voorbeeldwenk vir die demo. Goedgekeurde Wenke van die Dag van die WS12-span verskyn hier.',
  },
}

function atSouthAfricanTime(day: string, time: string): string {
  return new Date(`${day}T${time}:00+02:00`).toISOString()
}

export function demoNotifications(today: string, daysToTrial: number | null): AppNotification[] {
  const notifications: AppNotification[] = [
    {
      id: 'demo-notification-1',
      type: 'study_reminder',
      titleKey: 'notification.studyReminder',
      params: {},
      link: '/app/dashboard',
      readAt: null,
      createdAt: atSouthAfricanTime(today, '06:30'),
    },
    {
      id: 'demo-notification-3',
      type: 'achievement',
      titleKey: 'notification.streakMilestone',
      params: { days: 3 },
      link: null,
      readAt: atSouthAfricanTime(addDays(today, -2), '19:00'),
      createdAt: atSouthAfricanTime(addDays(today, -2), '18:10'),
    },
  ]
  if (daysToTrial !== null) {
    notifications.splice(1, 0, {
      id: 'demo-notification-2',
      type: 'exam_countdown',
      titleKey: 'notification.trialCountdown',
      params: { days: daysToTrial },
      link: '/app/profile',
      readAt: null,
      createdAt: atSouthAfricanTime(today, '06:00'),
    })
  }
  return notifications
}

// Goals and Planner sample data (Sprint 4), also worked out from the day the demo is opened.
// Titles and activities are the learner's own words, never lesson content.

export function demoGoals(today: string): Goal[] {
  return [
    {
      id: 'demo-goal-1',
      type: 'subject',
      subjectId: subjectId('MATH'),
      title: 'Improve Mathematics from 55% to 70%',
      currentValue: 55,
      targetValue: 70,
      deadline: addDays(today, 45),
      status: 'active',
      createdOn: addDays(today, -40),
    },
    {
      id: 'demo-goal-2',
      type: 'subject',
      subjectId: subjectId('PHSC'),
      title: 'Get 65% for Physical Sciences',
      currentValue: 58,
      targetValue: 65,
      deadline: addDays(today, 20),
      status: 'active',
      createdOn: addDays(today, -30),
    },
    {
      id: 'demo-goal-3',
      type: 'study',
      subjectId: null,
      title: 'Complete 12 study sessions this month',
      currentValue: 4,
      targetValue: 12,
      deadline: addDays(today, 24),
      status: 'active',
      createdOn: addDays(today, -6),
    },
    {
      id: 'demo-goal-4',
      type: 'academic',
      subjectId: null,
      title: 'Pass all my subjects',
      currentValue: 0,
      targetValue: null,
      deadline: null,
      status: 'active',
      createdOn: addDays(today, -60),
    },
  ]
}

export const demoStudyPreferences: StudyPreferences = {
  studyDays: [1, 2, 3, 4, 5, 6],
  studyTimes: ['afternoon', 'evening'],
}

export function demoSessions(today: string): StudySession[] {
  const session = (
    id: string,
    daysFromToday: number,
    time: string,
    durationMinutes: number,
    code: string,
    activity: string,
    changes: Partial<StudySession> = {},
  ): StudySession => ({
    id,
    subjectId: subjectId(code),
    activity,
    startsAt: `${addDays(today, daysFromToday)}T${time}:00+02:00`,
    durationMinutes,
    notes: null,
    status: 'planned',
    source: 'learner',
    completedAt: null,
    ...changes,
  })
  // The four days before today match the demo streak: one completed session on each.
  const done = (id: string, daysAgo: number, code: string, activity: string) =>
    session(id, -daysAgo, '16:00', 45, code, activity, {
      status: 'completed',
      completedAt: atSouthAfricanTime(addDays(today, -daysAgo), '16:50'),
    })
  return [
    done('demo-session-1', 4, 'MATH', 'Practise factorising'),
    done('demo-session-2', 3, 'PHSC', 'Summarise my notes'),
    done('demo-session-3', 2, 'ENHL', 'Read and annotate one poem'),
    done('demo-session-4', 1, 'MATH', 'Past paper, questions 1 to 3'),
    session('demo-session-5', 0, '16:00', 60, 'MATH', 'Past paper, questions 4 to 6', {
      notes: 'Check my answers with the memo.',
    }),
    session('demo-session-6', 0, '18:30', 45, 'PHSC', 'Practise the worked examples'),
    session('demo-session-7', 1, '16:00', 45, 'ENHL', 'Plan my essay'),
    session('demo-session-8', 2, '15:00', 45, 'MATH', 'planner.activity.practice', {
      source: 'template',
    }),
    session('demo-session-9', 3, '17:00', 60, 'PHSC', 'Past paper, questions 1 to 3'),
    session('demo-session-10', 5, '10:00', 90, 'MATH', 'Past paper, paper 1'),
    session('demo-session-11', 1, '18:00', 45, 'PHSC', 'planner.activity.revise', {
      status: 'proposed',
      source: 'template',
    }),
    session('demo-session-12', 2, '18:00', 45, 'ENHL', 'planner.activity.summarise', {
      status: 'proposed',
      source: 'template',
    }),
  ]
}

// Progress sample marks (Sprint 5): marks Thabo typed in himself, newest first. Physical
// Sciences sits more than 10 points below its target of 65, so it shows "needs attention".
// English has no marks yet, so its bar asks for one.

export interface DemoMark {
  id: string
  subjectId: string
  mark: number
  kind: MarkKind
  recordedOn: string
}

export function demoMarks(today: string): DemoMark[] {
  const mark = (id: string, code: string, value: number, kind: MarkKind, daysAgo: number) => ({
    id,
    subjectId: subjectId(code),
    mark: value,
    kind,
    recordedOn: addDays(today, -daysAgo),
  })
  return [
    mark('demo-mark-1', 'MATH', 68, 'test', 6),
    mark('demo-mark-2', 'PHSC', 52, 'test', 9),
    mark('demo-mark-3', 'MATH', 61, 'assignment', 20),
    mark('demo-mark-4', 'PHSC', 54, 'practice', 25),
    mark('demo-mark-5', 'MATH', 59, 'test', 34),
    mark('demo-mark-6', 'MATH', 55, 'test', 60),
  ]
}
