import type { StudySession } from '../../data/productivity'
import type { NextSession } from '../../domain/planner'
import { saClock, saDay } from '../../domain/saTime'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { formatDayLabel } from '../../ui/formatDate'
import type { useSessionText } from './sessionText'

interface NextSessionCardProps {
  next: NextSession<StudySession> | null
  today: string
  text: ReturnType<typeof useSessionText>
  onStart: (session: StudySession) => void
  onAdd: () => void
}

// The screen's next action (Product Bible 3.8): start the next session, or add one.
export function NextSessionCard({ next, today, text, onStart, onAdd }: NextSessionCardProps) {
  const { t, language } = useI18n()
  const session = next?.session
  return (
    <section
      aria-labelledby="planner-next-title"
      className="on-dark flex flex-col gap-3 rounded-3xl bg-gradient-to-br from-navy to-indigo p-5 text-white shadow-md"
    >
      <h2 id="planner-next-title" className="text-sm font-bold tracking-wide text-gold uppercase">
        {t('planner.next.title')}
      </h2>
      {session && next ? (
        <>
          <p className="text-xl font-bold break-words">{text.label(session)}</p>
          <p className="text-white/85">
            {next.state === 'in_progress'
              ? t('planner.next.now')
              : t('planner.next.when', {
                  day:
                    saDay(session.startsAt) === today
                      ? t('planner.tab.today')
                      : formatDayLabel(saDay(session.startsAt), language),
                  time: saClock(session.startsAt),
                })}
            {', '}
            {t('planner.session.duration', { minutes: session.durationMinutes })}
          </p>
          <Button variant="gold" className="self-start" onClick={() => onStart(session)}>
            {t('planner.next.action')}
          </Button>
        </>
      ) : (
        <>
          <p className="text-lg font-semibold">{t('planner.next.none')}</p>
          <Button variant="gold" className="self-start" onClick={onAdd}>
            {t('planner.add')}
          </Button>
        </>
      )}
    </section>
  )
}
