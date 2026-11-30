import { useSearchParams } from 'react-router-dom'
import { useLearnerProfile } from '../../data/useLearnerProfile'
import { useRepositoryQuery } from '../../data/useRepositoryQuery'
import { useI18n } from '../../i18n/useI18n'
import { ExamCountdown } from './ExamCountdown'

export function DashboardScreen() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const profile = useLearnerProfile()
  const summary = useRepositoryQuery((repository) => repository.getDashboardSummary())

  const firstTime = params.get('welcome') === '1'
  const greeting =
    profile.status !== 'ready'
      ? t('dashboard.greetingPlain')
      : firstTime
        ? t('dashboard.firstWelcome', { name: profile.profile.firstName })
        : t('dashboard.greeting', { name: profile.profile.firstName })
  return (
    <div className="flex flex-col gap-4">
      <section className="on-dark flex flex-col gap-4 rounded-3xl bg-gradient-to-br from-navy to-indigo p-5 text-white shadow-md sm:p-6">
        {profile.status === 'loading' ? (
          <div className="h-8 w-40 animate-pulse rounded-full bg-white/20 motion-reduce:animate-none" />
        ) : (
          <h1 className="text-2xl font-bold">{greeting}</h1>
        )}
        <ExamCountdown state={summary.state} onRetry={summary.retry} />
      </section>
    </div>
  )
}
