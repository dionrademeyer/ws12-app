import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { StudySession } from '../../data/productivity'
import { studyDays } from '../../domain/onboarding'
import { monthGrid, sessionsOnDay, weekView, type MonthCell } from '../../domain/planner'
import { addDays } from '../../domain/saTime'
import { useI18n } from '../../i18n/useI18n'
import { Icon } from '../../ui/Icon'
import { ProgressBar } from '../../ui/ProgressBar'
import { formatDayLabel, formatMonth } from '../../ui/formatDate'
import { SessionItem } from './SessionItem'
import type { useSessionText } from './sessionText'

export interface SessionListProps {
  today: string
  pending: ReadonlySet<string>
  text: ReturnType<typeof useSessionText>
  highlightedId: string | null
  onToggle: (session: StudySession, completed: boolean) => void
  onEdit: (session: StudySession) => void
  onDelete: (session: StudySession) => void
  onAdd: (day: string) => void
}

function SessionList({
  sessions,
  compact = false,
  ...props
}: SessionListProps & { sessions: StudySession[]; compact?: boolean }) {
  return (
    <ul className="flex flex-col divide-y divide-navy/10">
      {sessions.map((session) => (
        <SessionItem
          key={session.id}
          session={session}
          today={props.today}
          busy={props.pending.has(session.id)}
          text={props.text}
          compact={compact}
          highlighted={props.highlightedId === session.id}
          onToggle={props.onToggle}
          onEdit={props.onEdit}
          onDelete={props.onDelete}
        />
      ))}
    </ul>
  )
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center gap-2 self-start rounded-full px-3 text-sm font-semibold text-indigo hover:bg-indigo/5"
    >
      <Icon name="plus" className="h-5 w-5" />
      {label}
    </button>
  )
}

function PeriodNav({
  label,
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
}: {
  label: string
  previousLabel: string
  nextLabel: string
  onPrevious: () => void
  onNext: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={onPrevious}
        aria-label={previousLabel}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-navy shadow-sm ring-1 ring-navy/10 hover:bg-indigo/5"
      >
        <Icon name="back" className="h-5 w-5" />
      </button>
      <h2 className="text-center text-lg font-bold" aria-live="polite">
        {label}
      </h2>
      <button
        type="button"
        onClick={onNext}
        aria-label={nextLabel}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-navy shadow-sm ring-1 ring-navy/10 hover:bg-indigo/5"
      >
        <Icon name="back" className="h-5 w-5 rotate-180" />
      </button>
    </div>
  )
}

export function TodayView({ sessions, ...props }: SessionListProps & { sessions: StudySession[] }) {
  const { t, language } = useI18n()
  const list = sessionsOnDay(sessions, props.today)
  const done = list.filter((session) => session.status === 'completed').length
  return (
    <section
      aria-labelledby="planner-today-title"
      className="flex flex-col gap-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-navy/5"
    >
      <h2 id="planner-today-title" className="text-lg font-bold">
        {formatDayLabel(props.today, language)}
      </h2>
      {list.length > 0 ? (
        <>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">
              {t('planner.todayProgress', { done, total: list.length })}
            </p>
            <ProgressBar
              value={done}
              max={list.length}
              label={t('planner.progressLabel')}
              valueText={t('planner.todayProgress', { done, total: list.length })}
            />
          </div>
          <SessionList sessions={list} {...props} />
        </>
      ) : (
        <p className="text-navy/80">{t('planner.today.empty')}</p>
      )}
      <AddButton label={t('planner.add')} onClick={() => props.onAdd(props.today)} />
    </section>
  )
}

export function WeekView({
  sessions,
  anchor,
  onAnchorChange,
  ...props
}: SessionListProps & {
  sessions: StudySession[]
  anchor: string
  onAnchorChange: (day: string) => void
}) {
  const { t, language } = useI18n()
  const week = weekView(sessions, anchor)
  return (
    <div className="flex flex-col gap-4">
      <PeriodNav
        label={t('planner.week.label', { date: formatDayLabel(week.weekStart, language) })}
        previousLabel={t('planner.week.previous')}
        nextLabel={t('planner.week.next')}
        onPrevious={() => onAnchorChange(addDays(week.weekStart, -7))}
        onNext={() => onAnchorChange(addDays(week.weekStart, 7))}
      />
      <ol className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-7 xl:gap-2">
        {week.days.map((entry) => {
          const isToday = entry.day === props.today
          return (
            <li
              key={entry.day}
              aria-labelledby={`planner-day-${entry.day}`}
              className={`flex min-w-0 flex-col gap-2 rounded-3xl bg-white p-4 shadow-sm ring-1 xl:p-2 ${
                isToday ? 'ring-2 ring-indigo' : 'ring-navy/5'
              }`}
            >
              <h3 id={`planner-day-${entry.day}`} className="font-bold xl:text-sm">
                <span className="xl:hidden">{formatDayLabel(entry.day, language)}</span>
                <span className="hidden xl:inline">
                  {formatDayLabel(entry.day, language, 'short')}
                </span>
                {isToday && (
                  <span className="ml-2 rounded-full bg-indigo px-2 py-0.5 text-xs text-white">
                    {t('planner.month.today')}
                  </span>
                )}
              </h3>
              {entry.sessions.length > 0 ? (
                <SessionList sessions={entry.sessions} compact {...props} />
              ) : (
                <p className="text-sm text-navy/70">{t('planner.day.empty')}</p>
              )}
              <AddButtonForDay day={entry.day} onAdd={props.onAdd} />
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function AddButtonForDay({ day, onAdd }: { day: string; onAdd: (day: string) => void }) {
  const { t, language } = useI18n()
  return (
    <button
      type="button"
      onClick={() => onAdd(day)}
      aria-label={t('planner.addOn', { day: formatDayLabel(day, language) })}
      className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 self-start rounded-full px-3 text-sm font-semibold text-indigo hover:bg-indigo/5"
    >
      <Icon name="plus" className="h-5 w-5" />
      <span aria-hidden="true" className="xl:sr-only">
        {t('planner.add')}
      </span>
    </button>
  )
}

function cellLabel(cell: MonthCell, t: ReturnType<typeof useI18n>['t'], date: string): string {
  const parts = [date]
  if (cell.isToday) parts.push(t('planner.month.today'))
  if (cell.total > 0) {
    parts.push(t('planner.month.sessions', { count: cell.total }))
    parts.push(t('planner.month.done', { count: cell.completed }))
  }
  if (cell.proposed > 0) parts.push(t('planner.month.suggested', { count: cell.proposed }))
  if (cell.total === 0 && cell.proposed === 0) parts.push(t('planner.month.nothing'))
  return parts.join(', ')
}

const maxDots = 3

export function MonthView({
  sessions,
  anchor,
  onAnchorChange,
  ...props
}: SessionListProps & {
  sessions: StudySession[]
  anchor: string
  onAnchorChange: (day: string) => void
}) {
  const { t, language } = useI18n()
  const month = anchor.slice(0, 7)
  const grid = monthGrid(sessions, month, props.today)
  const gridRef = useRef<HTMLDivElement>(null)
  // After an arrow key, focus follows the newly selected day once it is drawn.
  const focusDay = useRef<string | null>(null)
  const list = sessionsOnDay(sessions, anchor).filter((session) => session.status !== 'proposed')

  useEffect(() => {
    if (focusDay.current !== anchor) return
    focusDay.current = null
    gridRef.current?.querySelector<HTMLElement>(`[data-day="${anchor}"]`)?.focus()
  }, [anchor])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    }
    const step = moves[event.key]
    if (step === undefined) return
    event.preventDefault()
    const day = addDays(anchor, step)
    focusDay.current = day
    onAnchorChange(day)
  }

  const firstOf = (day: string) => `${day.slice(0, 7)}-01`

  return (
    <div className="flex flex-col gap-4">
      <PeriodNav
        label={formatMonth(month, language)}
        previousLabel={t('planner.month.previous')}
        nextLabel={t('planner.month.next')}
        onPrevious={() => onAnchorChange(firstOf(addDays(firstOf(anchor), -1)))}
        onNext={() => onAnchorChange(firstOf(addDays(firstOf(anchor), 31)))}
      />
      <div className="rounded-3xl bg-white py-2 shadow-sm ring-1 ring-navy/5 sm:p-4">
        <div
          aria-hidden="true"
          className="grid grid-cols-7 gap-0.5 pb-1 text-center text-xs font-bold text-navy/70 sm:gap-1"
        >
          {studyDays.map((day) => (
            <span key={day}>{t(`day.${day}`)}</span>
          ))}
        </div>
        <div ref={gridRef} onKeyDown={onKeyDown} className="grid grid-cols-7 gap-0.5 sm:gap-1">
          {grid.weeks.flat().map((cell) => {
            const selected = cell.day === anchor
            const dots = Math.min(cell.total, maxDots)
            return (
              <button
                key={cell.day}
                type="button"
                data-day={cell.day}
                tabIndex={selected ? 0 : -1}
                aria-pressed={selected}
                aria-label={cellLabel(cell, t, formatDayLabel(cell.day, language))}
                onClick={() => onAnchorChange(cell.day)}
                className={`flex min-h-12 min-w-0 flex-col items-center justify-start gap-1 rounded-xl pt-1.5 pb-1 text-sm sm:min-h-16 ${
                  selected
                    ? 'bg-indigo font-bold text-white'
                    : cell.inMonth
                      ? 'text-navy hover:bg-indigo/10'
                      : 'text-navy/45 hover:bg-indigo/5'
                } ${cell.isToday && !selected ? 'ring-2 ring-indigo ring-inset' : ''}`}
              >
                <span>{Number(cell.day.slice(8))}</span>
                <span className="flex h-2 items-center gap-0.5">
                  {Array.from({ length: dots }, (_, index) => (
                    <span
                      key={index}
                      className={`h-1.5 w-1.5 rounded-full ${
                        index < cell.completed
                          ? selected
                            ? 'bg-gold'
                            : 'bg-indigo'
                          : selected
                            ? 'ring-1 ring-white'
                            : 'ring-1 ring-indigo'
                      }`}
                    />
                  ))}
                  {cell.proposed > 0 && <span className="h-1.5 w-1.5 rounded-full bg-gold" />}
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <section
        aria-labelledby="planner-month-day"
        className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-navy/5"
      >
        <h3 id="planner-month-day" className="text-lg font-bold">
          {t('planner.month.selected', { date: formatDayLabel(anchor, language) })}
        </h3>
        {list.length > 0 ? (
          <SessionList sessions={list} {...props} />
        ) : (
          <p className="text-navy/80">{t('planner.day.empty')}</p>
        )}
        <AddButton label={t('planner.add')} onClick={() => props.onAdd(anchor)} />
      </section>
    </div>
  )
}
