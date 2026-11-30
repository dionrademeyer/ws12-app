import { Link } from 'react-router-dom'
import type { DashboardSummary } from '../../data/dashboard'
import type { QueryState } from '../../data/useRepositoryQuery'
import { useI18n } from '../../i18n/useI18n'
import { buttonClass } from '../../ui/buttonClass'
import { formatDate } from '../../ui/formatDate'
import { InlineError, SkeletonLines } from '../../ui/LoadStates'

interface ExamCountdownProps {
  state: QueryState<DashboardSummary>
  onRetry: () => void
}

// Sits inside the navy hero: the next exam first, with the finals as a smaller line.
export function ExamCountdown({ state, onRetry }: ExamCountdownProps) {
  const { t, language } = useI18n()

  if (state.status === 'loading') return <SkeletonLines lines={3} onDark />
  if (state.status === 'error') {
    return <InlineError message={t('countdown.error')} onRetry={onRetry} onDark />
  }

  const { nextExam, finalExam } = state.data
  if (!nextExam) {
    return (
      <div className="flex flex-col items-start gap-3">
        <h2 className="text-xl font-bold">{t('countdown.emptyTitle')}</h2>
        <p className="text-white/90">{t('countdown.emptyBody')}</p>
        <Link to="/app/profile" className={buttonClass('gold')}>
          {t('countdown.emptyAction')}
        </Link>
      </div>
    )
  }

  const label = nextExam.kind === 'trial' ? t('countdown.trialLabel') : t('countdown.finalLabel')
  const showFinals = nextExam.kind === 'trial' && finalExam !== null
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-sm font-bold tracking-[0.12em] text-white/90 uppercase">
        <span className="sr-only">{t('countdown.title')}: </span>
        {label}
      </h2>
      {nextExam.days === 0 ? (
        <p className="text-4xl font-extrabold text-gold">{t('countdown.today')}</p>
      ) : (
        <p className="flex items-baseline gap-3">
          <span className="text-6xl leading-none font-extrabold text-gold tabular-nums">
            {nextExam.days}
          </span>
          <span className="text-lg font-semibold">
            {nextExam.days === 1 ? t('countdown.dayToGo') : t('countdown.daysToGo')}
          </span>
        </p>
      )}
      <p className="text-white/90">
        {t('countdown.startsOn', { date: formatDate(nextExam.on, language) })}
      </p>
      {showFinals && (
        <p className="font-semibold">
          {finalExam.days === 1
            ? t('countdown.finalsTomorrow')
            : t('countdown.finalsIn', { days: finalExam.days })}
        </p>
      )}
      <p className="mt-1 text-white/90">{t('countdown.encourage')}</p>
      <Link
        to="/app/profile"
        className="inline-flex min-h-11 items-center self-start font-semibold underline underline-offset-4"
      >
        {t('countdown.viewDates')}
      </Link>
    </div>
  )
}
