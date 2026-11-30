import { useI18n } from '../i18n/useI18n'

export function LoadingCard() {
  const { t } = useI18n()
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="h-32 animate-pulse rounded-3xl bg-navy/10 motion-reduce:animate-none" />
      <div className="h-24 animate-pulse rounded-3xl bg-navy/10 motion-reduce:animate-none" />
    </div>
  )
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n()
  return (
    <div role="alert" className="rounded-3xl bg-white p-5 text-center shadow-sm">
      <p className="font-medium">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 min-h-11 rounded-full bg-indigo px-5 font-semibold text-white"
      >
        {t('common.retry')}
      </button>
    </div>
  )
}

// A card that fails shows its own small retry and leaves the rest of the page working.
export function InlineError({
  message,
  onRetry,
  onDark = false,
}: {
  message: string
  onRetry: () => void
  onDark?: boolean
}) {
  const { t } = useI18n()
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="font-medium">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className={`min-h-11 rounded-full px-5 font-semibold ${
          onDark ? 'bg-white text-navy' : 'bg-indigo text-white'
        }`}
      >
        {t('common.retry')}
      </button>
    </div>
  )
}

export function SkeletonLines({ lines = 3, onDark = false }: { lines?: number; onDark?: boolean }) {
  const { t } = useI18n()
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">{t('common.loading')}</span>
      {Array.from({ length: lines }, (_, index) => (
        <div
          key={index}
          className={`h-5 animate-pulse rounded-full motion-reduce:animate-none ${
            onDark ? 'bg-white/20' : 'bg-navy/10'
          } ${index === 0 ? 'w-2/3' : 'w-full'}`}
        />
      ))}
    </div>
  )
}
