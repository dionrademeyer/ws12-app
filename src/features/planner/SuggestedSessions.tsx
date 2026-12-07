import type { StudySession } from '../../data/productivity'
import { saClock, saDay } from '../../domain/saTime'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { formatDayLabel } from '../../ui/formatDate'
import type { useSessionText } from './sessionText'

export const suggestedHeadingId = 'planner-suggested-title'

interface SuggestedSessionsProps {
  proposals: StudySession[]
  pending: ReadonlySet<string>
  acceptingAll: boolean
  text: ReturnType<typeof useSessionText>
  onAccept: (session: StudySession) => void
  onReject: (session: StudySession) => void
  onAcceptAll: () => void
}

// Template and AI sessions waiting for the learner (Product Bible 3.8). They are not part of
// the plan, and never counted, until the learner accepts them.
export function SuggestedSessions({
  proposals,
  pending,
  acceptingAll,
  text,
  onAccept,
  onReject,
  onAcceptAll,
}: SuggestedSessionsProps) {
  const { t, language } = useI18n()
  return (
    <section
      aria-labelledby={suggestedHeadingId}
      className="flex flex-col gap-3 rounded-3xl bg-cream p-5 shadow-sm ring-1 ring-gold/40"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={suggestedHeadingId} tabIndex={-1} className="text-lg font-bold">
          {t('planner.proposals.title')}
        </h2>
        {proposals.length > 1 && (
          <Button className="min-h-11 px-5" busy={acceptingAll} onClick={onAcceptAll}>
            {t('planner.proposals.acceptAll')}
          </Button>
        )}
      </div>
      <p className="text-sm text-navy/80">{t('planner.proposals.body')}</p>
      <ul className="flex flex-col divide-y divide-navy/10">
        {proposals.map((session) => {
          const label = text.label(session)
          const busy = acceptingAll || pending.has(session.id)
          return (
            <li
              key={session.id}
              className="flex flex-col gap-2 py-3 min-[400px]:flex-row min-[400px]:items-center"
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-semibold text-navy/75">
                  {t('planner.next.when', {
                    day: formatDayLabel(saDay(session.startsAt), language),
                    time: saClock(session.startsAt),
                  })}
                  {', '}
                  {t('planner.session.duration', { minutes: session.durationMinutes })}
                </span>
                <span className="font-semibold break-words">{label}</span>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  className="min-h-11 px-4 text-sm"
                  disabled={busy}
                  aria-label={t('planner.proposals.acceptLabel', { session: label })}
                  onClick={() => onAccept(session)}
                >
                  {t('planner.proposals.accept')}
                </Button>
                <Button
                  variant="ghost"
                  className="min-h-11 px-4 text-sm"
                  disabled={busy}
                  aria-label={t('planner.proposals.rejectLabel', { session: label })}
                  onClick={() => onReject(session)}
                >
                  {t('planner.proposals.reject')}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
