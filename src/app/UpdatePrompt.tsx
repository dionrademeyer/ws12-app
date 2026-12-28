import { useSyncExternalStore } from 'react'
import { useI18n } from '../i18n/useI18n'
import {
  applyUpdate,
  dismissUpdate,
  subscribeToUpdate,
  updateIsReady,
} from '../pwa/serviceWorkerClient'

// Shown when a new version of the app has downloaded. It is announced politely and does not
// take focus, so it never interrupts what the learner is doing. The live region has no status
// role, so it never competes with a screen's own loading status.
export function UpdatePrompt() {
  const { t } = useI18n()
  const ready = useSyncExternalStore(subscribeToUpdate, updateIsReady, () => false)

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(4.5rem+env(safe-area-inset-top))] z-40 flex justify-center px-4">
      <div aria-live="polite" className="w-full max-w-md empty:hidden">
        {ready && (
          <div className="on-dark pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-navy py-2 pr-2 pl-4 text-white shadow-xl">
            <p className="font-semibold">{t('pwa.updateReady')}</p>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={dismissUpdate}
                className="min-h-11 rounded-full px-3 font-semibold text-white/90 hover:bg-white/10"
              >
                {t('pwa.updateLater')}
              </button>
              <button
                type="button"
                onClick={applyUpdate}
                className="min-h-11 rounded-full bg-gold px-4 font-bold text-navy hover:bg-gold/90"
              >
                {t('pwa.updateNow')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
