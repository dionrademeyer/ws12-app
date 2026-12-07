import { useId } from 'react'
import type { StudySession } from '../../data/productivity'
import { saDay } from '../../domain/saTime'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from '../../ui/Icon'
import { sessionCheckboxId, sessionDeleteId, type useSessionText } from './sessionText'

interface SessionItemProps {
  session: StudySession
  today: string
  busy: boolean
  text: ReturnType<typeof useSessionText>
  // In the seven narrow week columns on wide screens, the buttons sit under the details.
  compact?: boolean
  highlighted?: boolean
  onToggle: (session: StudySession, completed: boolean) => void
  onEdit: (session: StudySession) => void
  onDelete: (session: StudySession) => void
}

const iconButton =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-navy/75 hover:bg-navy/5'

export function SessionItem({
  session,
  today,
  busy,
  text,
  compact = false,
  highlighted = false,
  onToggle,
  onEdit,
  onDelete,
}: SessionItemProps) {
  const { t } = useI18n()
  const laterId = useId()
  const done = session.status === 'completed'
  // The server lets a session be completed from its own day on, never before.
  const later = !done && saDay(session.startsAt) > today
  const subject = text.subjectName(session.subjectId)
  const label = text.label(session)
  const checkboxId = sessionCheckboxId(session.id)

  return (
    <li
      className={`flex items-start gap-1 rounded-2xl py-2 ${compact ? 'xl:flex-col xl:items-stretch' : ''} ${
        highlighted ? 'bg-gold/15 px-2 ring-2 ring-gold' : ''
      }`}
    >
      <label
        htmlFor={checkboxId}
        className={`flex min-h-11 min-w-0 flex-1 items-start gap-3 py-1 ${
          compact ? 'xl:flex-col xl:gap-2 xl:text-sm' : ''
        } ${later ? 'cursor-default' : 'cursor-pointer'}`}
      >
        <input
          id={checkboxId}
          type="checkbox"
          checked={done}
          disabled={later}
          aria-busy={busy || undefined}
          aria-describedby={later ? laterId : undefined}
          onChange={(event) => {
            if (!busy) onToggle(session, event.target.checked)
          }}
          className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer accent-indigo disabled:cursor-not-allowed"
        />
        <span className="flex min-w-0 flex-col gap-0.5 hyphens-auto">
          <span className="text-sm font-semibold text-navy/75">
            {text.timeRange(session)}
            <span className="sr-only">, </span>
            <span className="ml-2 inline-block rounded-full bg-navy/5 px-2 py-0.5 text-xs font-bold text-navy">
              {t('planner.session.duration', { minutes: session.durationMinutes })}
            </span>
          </span>
          <span className={`font-semibold break-words ${done ? 'text-navy/70 line-through' : ''}`}>
            {subject ?? t('planner.session.general')}
          </span>
          <span className="break-words text-navy/85">{text.activityText(session.activity)}</span>
          {session.notes && (
            <span className="text-sm break-words text-navy/70">{session.notes}</span>
          )}
          {/* The tick box already says whether it is done, so the badge stays out of its name. */}
          <span
            aria-hidden="true"
            className={`self-start rounded-full px-2 py-0.5 text-xs font-bold ${
              done ? 'bg-emerald-100 text-emerald-900' : 'bg-navy/5 text-navy'
            }`}
          >
            {done ? t('planner.session.done') : t('planner.session.toDo')}
          </span>
          {later && (
            // Shown in small text and read as the tick box's description, not its name.
            <span id={laterId} aria-hidden="true" className="text-xs text-navy/70">
              {t('planner.session.later')}
            </span>
          )}
        </span>
      </label>
      <div className={`flex shrink-0 ${compact ? 'xl:-ml-2.5' : ''}`}>
        <button
          type="button"
          onClick={() => onEdit(session)}
          aria-label={t('planner.session.edit', { session: label })}
          className={iconButton}
        >
          <Icon name="edit" className="h-5 w-5" />
        </button>
        <button
          id={sessionDeleteId(session.id)}
          type="button"
          onClick={() => onDelete(session)}
          aria-label={t('planner.session.delete', { session: label })}
          className={`${iconButton} hover:bg-red-50 hover:text-red-800`}
        >
          <Icon name="trash" className="h-5 w-5" />
        </button>
      </div>
    </li>
  )
}
