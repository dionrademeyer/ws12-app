import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { DashboardSummary, StudyTask, StudyTaskInput } from '../../data/dashboard'
import { errorCodeOf } from '../../data/errors'
import { useLearnerProfile } from '../../data/useLearnerProfile'
import { useRepositoryQuery } from '../../data/useRepositoryQuery'
import { errorMessageKey } from '../../i18n/errorMessages'
import { useI18n } from '../../i18n/useI18n'
import { localClock } from '../../domain/nextWin'
import { useUnreadCount } from '../notifications/unreadCount'
import { ExamCountdown } from './ExamCountdown'
import { weekdayIndex } from './days'
import { NextWinCard } from './NextWinCard'
import { StreakCard } from './StreakCard'
import { TipCard } from './TipCard'
import { TodayPlan, todayPlanHeadingId, type PlanMessage } from './TodayPlan'
import { useTodayTasks } from './useTodayTasks'

export function DashboardScreen() {
  const { t, language } = useI18n()
  const [params] = useSearchParams()
  const profile = useLearnerProfile()
  const summary = useRepositoryQuery((repository) => repository.getDashboardSummary())
  // The plan uses the server's South African "today"; if the summary fails it still loads
  // with the same day worked out on this device.
  const today =
    summary.state.status === 'ready'
      ? summary.state.data.today
      : summary.state.status === 'error'
        ? localClock(new Date()).today
        : null
  const tasks = useTodayTasks(today)
  // Your Next Win v2 also reads marks, activity per subject and goals.
  const progress = useRepositoryQuery((repository) => repository.getProgress())
  const goals = useRepositoryQuery((repository) => repository.listGoals())
  const [message, setMessage] = useState<PlanMessage | null>(null)
  const [adding, setAdding] = useState(false)
  const [milestone, setMilestone] = useState<number | null>(null)

  const subjects = profile.status === 'ready' ? profile.profile.subjects : []
  const summaryData = summary.state.status === 'ready' ? summary.state.data : null
  const { setData: setSummary } = summary
  const { setCount: setUnread } = useUnreadCount()

  // The bell uses the count from the summary here instead of asking again.
  const unread = summaryData?.unreadNotifications
  useEffect(() => {
    if (unread !== undefined) setUnread(unread)
  }, [unread, setUnread])

  const updateSummary = useCallback(
    (change: (current: DashboardSummary) => DashboardSummary) => {
      if (summaryData) setSummary(change(summaryData))
    },
    [summaryData, setSummary],
  )

  const showError = useCallback(
    (error: unknown) => setMessage({ tone: 'error', text: t(errorMessageKey(errorCodeOf(error))) }),
    [t],
  )

  async function toggle(task: StudyTask, done: boolean) {
    setMessage(null)
    try {
      const result = await tasks.toggle(task, done)
      const counts = { done: result.tasksDoneToday, total: result.tasksToday }
      setMessage({ tone: 'info', text: t(done ? 'plan.ticked' : 'plan.unticked', counts) })
      // An untick, or a tick that reaches no milestone, takes down an earlier celebration so
      // the banner never disagrees with the streak.
      setMilestone(done ? result.milestone : null)
      updateSummary((current) => {
        const week = [...current.streak.week]
        week[weekdayIndex(current.today)] = result.streak.lastActiveOn === current.today
        return {
          ...current,
          streak: { ...result.streak, week },
          tasksToday: result.tasksToday,
          tasksDoneToday: result.tasksDoneToday,
        }
      })
    } catch (error) {
      showError(error)
    }
  }

  async function add(input: StudyTaskInput) {
    setMessage(null)
    await tasks.add(input)
    setMessage({ tone: 'info', text: t('plan.added') })
  }

  async function update(taskId: string, input: StudyTaskInput) {
    setMessage(null)
    await tasks.update(taskId, input)
    setMessage({ tone: 'info', text: t('plan.updated') })
  }

  async function remove(task: StudyTask) {
    setMessage(null)
    try {
      await tasks.remove(task.id)
      setMessage({ tone: 'info', text: t('plan.deleted') })
    } catch (error) {
      showError(error)
    }
  }

  const focusPlan = useCallback(() => document.getElementById(todayPlanHeadingId)?.focus(), [])

  const planToday = useCallback(() => {
    setAdding(true)
    focusPlan()
  }, [focusPlan])

  const retryNextWin = () => {
    if (summary.state.status === 'error') summary.retry()
    if (tasks.state.status === 'error') tasks.retry()
  }

  const firstTime = params.get('welcome') === '1'
  const greeting =
    profile.status !== 'ready'
      ? t('dashboard.greetingPlain')
      : firstTime
        ? t('dashboard.firstWelcome', { name: profile.profile.firstName })
        : t('dashboard.greeting', { name: profile.profile.firstName })

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <section className="on-dark flex flex-col gap-4 rounded-3xl bg-gradient-to-br from-navy to-indigo p-5 text-white shadow-md sm:p-6 md:col-span-2">
        {profile.status === 'loading' ? (
          <div className="h-8 w-40 animate-pulse rounded-full bg-white/20 motion-reduce:animate-none" />
        ) : (
          <h1 className="text-2xl font-bold">{greeting}</h1>
        )}
        <ExamCountdown state={summary.state} onRetry={summary.retry} />
      </section>
      <div className="md:col-span-2">
        <TodayPlan
          state={tasks.state}
          subjects={subjects}
          pending={tasks.pending}
          message={message}
          adding={adding}
          onAddingChange={setAdding}
          onRetry={tasks.retry}
          onToggle={toggle}
          onAdd={add}
          onUpdate={update}
          onDelete={remove}
        />
      </div>
      <StreakCard
        state={summary.state}
        milestone={milestone}
        onRetry={summary.retry}
        onStart={focusPlan}
        onCloseMilestone={() => setMilestone(null)}
      />
      <TipCard key={language} />
      <div className="md:col-span-2">
        <NextWinCard
          summary={summary.state}
          tasks={tasks.state}
          subjects={subjects}
          progress={progress.state}
          goals={goals.state}
          onRetry={retryNextWin}
          onPlanToday={planToday}
          onOpenPlan={focusPlan}
        />
      </div>
    </div>
  )
}
