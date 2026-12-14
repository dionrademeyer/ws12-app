import { useCallback } from 'react'
import { durationText } from '../../domain/parentSummary'
import type { MessageKey } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'

// Study time in the learner's language, for example "2 h 15 min" or "2 uur 15 min".
export function useDuration(): (minutes: number) => string {
  const { t } = useI18n()
  return useCallback(
    (minutes: number) => durationText(minutes, (key, params) => t(key as MessageKey, params)),
    [t],
  )
}
