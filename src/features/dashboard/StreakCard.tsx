import { Link } from 'react-router-dom'
import type { DashboardSummary } from '../../data/dashboard'
import type { QueryState } from '../../data/useRepositoryQuery'
import type { MessageKey } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { buttonClass } from '../../ui/buttonClass'
import { Icon } from '../../ui/Icon'
import { InlineError, SkeletonLines } from '../../ui/LoadStates'
import { weekdayIndex } from './days'

const weekDays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

interface StreakCardProps {
  state: QueryState<DashboardSummary>
  milestone: number | null
  onRetry: () => void
  onStart: () => void
  onCloseMilestone: () => void
}

export function StreakCard({
  state,
  milestone,
  onRetry,
  onStart,
  onCloseMilestone,
}: StreakCardProps) {
  const { t } = useI18n()

  return (
    <section
      aria-labelledby="streak-title"
      className="flex flex-col gap-4 rounded-3xl bg-mint p-5 shadow-sm ring-1 ring-emerald-900/10"
    >
      <h2
        id="streak-title"
        className="flex items-center gap-2 text-sm font-bold tracking-[0.12em] uppercase"
      >
        <Icon name="flame" className="h-5 w-5 text-orange-700" />
        {t('streak.title')}
      </h2>

      <div aria-live="polite" className="empty:hidden">
        {milestone !== null && (
          <div className="flex items-start gap-3 rounded-2xl bg-navy p-4 text-white motion-safe:animate-pop">
            <Icon name="spark" className="mt-0.5 h-6 w-6 shrink-0 text-gold" />
            <p className="flex-1 font-semibold">{t('streak.milestone', { days: milestone })}</p>
            <button
              type="button"
              onClick={onCloseMilestone}
              aria-label={t('streak.closeMilestone')}
              className="on-dark -m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl hover:bg-white/10"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        )}
      </div>

      {state.status === 'loading' && <SkeletonLines lines={3} />}
      {state.status === 'error' && <InlineError message={t('streak.error')} onRetry={onRetry} />}
      {state.status === 'ready' && <StreakBody summary={state.data} onStart={onStart} />}
    </section>
  )
}

function StreakBody({ summary, onStart }: { summary: DashboardSummary; onStart: () => void }) {
  const { t } = useI18n()
  const { current, longest, lastActiveOn, week } = summary.streak
  const activeToday = lastActiveOn === summary.today
  const todayIndex = weekdayIndex(summary.today)

  return (
    <>
      {current > 0 ? (
        <div>
          <p className="text-3xl font-extrabold uppercase">{t('streak.days', { days: current })}</p>
          <p className="mt-1 font-medium">
            {activeToday ? t('streak.onFire') : t('streak.keepGoing')}
          </p>
        </div>
      ) : (
        <div>
          <p className="text-xl font-bold">
            {longest > 0 ? t('streak.restartTitle') : t('streak.emptyTitle')}
          </p>
          <p className="mt-1">{t('streak.emptyBody')}</p>
        </div>
      )}

      <div>
        <h3 className="sr-only">{t('streak.week')}</h3>
        <ol className="grid grid-cols-7 gap-1">
          {weekDays.map((day, index) => {
            const studied = week[index] === true
            const isToday = index === todayIndex
            const dayName = t(`day.long.${day}` as MessageKey)
            const label = t(studied ? 'streak.dayStudied' : 'streak.dayNotStudied', {
              day: dayName,
            })
            return (
              <li key={day} className="flex flex-col items-center gap-1">
                <span aria-hidden="true" className="text-xs font-semibold">
                  {t(`day.${day}` as MessageKey)}
                </span>
                <span
                  aria-hidden="true"
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${
                    studied ? 'bg-indigo text-white' : 'bg-white text-navy/40 ring-1 ring-navy/20'
                  } ${isToday ? 'ring-2 ring-navy ring-offset-2 ring-offset-mint' : ''}`}
                >
                  {studied && <Icon name="check" className="h-5 w-5" />}
                </span>
                <span className="sr-only">
                  {isToday ? `${label}, ${t('streak.today')}` : label}
                </span>
              </li>
            )
          })}
        </ol>
      </div>

      {longest > 0 && <p className="text-sm font-medium">{t('streak.best', { days: longest })}</p>}

      {activeToday ? (
        <Link to="/app/progress" className={`${buttonClass('secondary')} self-start`}>
          {t('streak.seeProgress')}
        </Link>
      ) : (
        <Button className="self-start" onClick={onStart}>
          {t('streak.start')}
        </Button>
      )}
    </>
  )
}
