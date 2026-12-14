import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import type { DashboardSummary, StudyTask } from '../../data/dashboard'
import type { SubjectSummary } from '../../data/learner'
import type { ProgressSummary } from '../../data/progress'
import type { QueryState } from '../../data/useRepositoryQuery'
import { useTrack, useTrackOnce } from '../../data/useTrack'
import type { Goal } from '../../domain/goals'
import { recommendNextWin } from '../../domain/nextWin'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { buttonClass } from '../../ui/buttonClass'
import { Icon } from '../../ui/Icon'
import { InlineError, SkeletonLines } from '../../ui/LoadStates'
import { buildNextWinSnapshot } from './nextWinSnapshot'

interface NextWinCardProps {
  summary: QueryState<DashboardSummary>
  tasks: QueryState<StudyTask[]>
  subjects: SubjectSummary[]
  // Your Next Win v2 inputs. If either fails to load, the card still recommends from the rest.
  progress: QueryState<ProgressSummary>
  goals: QueryState<Goal[]>
  onRetry: () => void
  // Rules that are done on the Dashboard itself act here instead of opening another screen.
  onPlanToday: () => void
  onOpenPlan: () => void
}

export function NextWinCard({
  summary,
  tasks,
  subjects,
  progress,
  goals,
  onRetry,
  onPlanToday,
  onOpenPlan,
}: NextWinCardProps) {
  const { t, language } = useI18n()
  const track = useTrack()

  const win = useMemo(() => {
    if (summary.status !== 'ready' || tasks.status !== 'ready') return null
    if (progress.status === 'loading' || goals.status === 'loading') return null
    return recommendNextWin(
      buildNextWinSnapshot({
        now: new Date(),
        summary: summary.data,
        tasks: tasks.data,
        subjects,
        language,
        progress: progress.status === 'ready' ? progress.data : null,
        goals: goals.status === 'ready' ? goals.data : null,
        taskLabel: (subject, task) => t('nextWin.taskLabel', { subject, task }),
      }),
    )
  }, [summary, tasks, subjects, progress, goals, language, t])

  // Counted once per recommendation per day, for the Next Win acceptance rate (Product Bible
  // 10.3). Only the rule code is sent.
  const today = summary.status === 'ready' ? summary.data.today : null
  useTrackOnce(
    win ? { name: 'next_win_shown', props: { rule_code: win.rule } } : null,
    win && today ? `next_win:${today}:${win.id}` : null,
  )
  const acted = () => win && track({ name: 'next_win_acted', props: { rule_code: win.rule } })
  const planToday = () => {
    acted()
    onPlanToday()
  }
  const openPlan = () => {
    acted()
    onOpenPlan()
  }
  const link = win?.subjectId
    ? `${win.route}?subject=${encodeURIComponent(win.subjectId)}`
    : win?.route

  const failed = summary.status === 'error' || tasks.status === 'error'

  return (
    <section
      aria-labelledby="next-win-title"
      className="on-dark flex flex-col gap-3 rounded-3xl bg-gradient-to-br from-indigo to-violet-700 p-5 text-white shadow-md sm:p-6"
    >
      <h2
        id="next-win-title"
        className="flex items-center gap-2 text-sm font-bold tracking-[0.12em] uppercase"
      >
        <Icon name="spark" className="h-5 w-5 text-gold" />
        {t('nextWin.heading')}
      </h2>
      {failed ? (
        <InlineError message={t('nextWin.error')} onRetry={onRetry} onDark />
      ) : !win ? (
        <SkeletonLines lines={3} onDark />
      ) : (
        <div data-rule={win.rule} className="flex flex-col items-start gap-3">
          <p className="text-2xl font-bold">{t(win.titleKey, win.params)}</p>
          <p className="text-white/90">{t(win.bodyKey, win.params)}</p>
          {win.rule === 'plan_today' ? (
            <Button variant="gold" onClick={planToday}>
              {t(win.actionKey, win.params)}
            </Button>
          ) : win.rule === 'next_task' || win.rule === 'keep_streak' ? (
            <Button variant="gold" onClick={openPlan}>
              {t(win.actionKey, win.params)}
            </Button>
          ) : (
            <Link to={link ?? win.route} onClick={acted} className={buttonClass('gold')}>
              {t(win.actionKey, win.params)}
            </Link>
          )}
        </div>
      )}
    </section>
  )
}
