import { Link } from 'react-router-dom'
import { useSession } from '../../auth/useSession'
import { useRepositoryQuery } from '../../data/useRepositoryQuery'
import { useTrackOnce } from '../../data/useTrack'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from '../../ui/Icon'
import { InlineError, SkeletonLines } from '../../ui/LoadStates'

// Tip text comes only from approved rows in the tips table. Remount with the language as the
// key so a language change loads the tip again.
export function TipCard() {
  const { t, language } = useI18n()
  const { mode } = useSession()
  const tip = useRepositoryQuery((repository) => repository.getTipOfTheDay(language))
  const { state } = tip
  const shown = state.status === 'ready' ? state.data : null
  useTrackOnce(
    shown ? { name: 'tip_viewed', props: { tip_id: shown.id } } : null,
    shown ? `tip:${shown.id}` : null,
  )

  return (
    <section
      aria-labelledby="tip-title"
      className="flex flex-col gap-3 rounded-3xl bg-cream p-5 shadow-sm ring-1 ring-amber-900/10"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="tip-title"
          className="flex items-center gap-2 text-sm font-bold tracking-[0.12em] uppercase"
        >
          <Icon name="strategies" className="h-5 w-5 text-amber-800" />
          {t('tip.title')}
        </h2>
        {mode === 'demo' && state.status === 'ready' && state.data && (
          <span className="rounded-full bg-gold px-3 py-1 text-xs font-bold text-navy">
            {t('tip.demo')}
          </span>
        )}
      </div>

      {state.status === 'loading' && <SkeletonLines lines={2} />}
      {state.status === 'error' && <InlineError message={t('tip.error')} onRetry={tip.retry} />}
      {state.status === 'ready' && !state.data && <p className="text-navy/80">{t('tip.empty')}</p>}
      {state.status === 'ready' && state.data && (
        <>
          <p lang={state.data.language} className="text-lg font-medium">
            {state.data.text}
          </p>
          {language === 'af' && state.data.language === 'en' && (
            <p className="text-sm text-navy/75">{t('tip.afrikaansSoon')}</p>
          )}
          <Link
            to="/app/strategies"
            className="inline-flex min-h-11 items-center gap-2 self-start font-bold text-indigo uppercase underline-offset-4 hover:underline"
          >
            {t('tip.more')}
            <Icon name="arrow" className="h-5 w-5" />
          </Link>
        </>
      )}
    </section>
  )
}
