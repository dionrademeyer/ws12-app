import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AppError, errorCodeOf } from '../../data/errors'
import { useTrack } from '../../data/useTrack'
import type { StudySession, StudySessionChanges } from '../../data/productivity'
import { useLearnerProfile } from '../../data/useLearnerProfile'
import { isProposal, nextSession, occupiesTime } from '../../domain/planner'
import { addDays, clockText, minutesOfDay, saClock, saDay, weekStartOf } from '../../domain/saTime'
import { starterPlanEmptyKeys, type StarterPlanEmptyReason } from '../../domain/starterPlan'
import { errorMessageKey } from '../../i18n/errorMessages'
import { isMessageKey } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { LoadError, LoadingCard } from '../../ui/LoadStates'
import { Notice } from '../../ui/Notice'
import { Tabs } from '../../ui/Tabs'
import { useSouthAfricanToday } from '../../ui/useSouthAfricanToday'
import { UndoToast } from '../../ui/UndoToast'
import { NextSessionCard } from './NextSessionCard'
import { MonthView, TodayView, WeekView, type SessionListProps } from './PlannerViews'
import { SessionForm, type SessionFormStart } from './SessionForm'
import { SuggestedSessions, suggestedHeadingId } from './SuggestedSessions'
import { sessionCheckboxId, sessionDeleteId, useSessionText } from './sessionText'
import { starterWeek } from './starter'
import { usePlannerSessions, type DayRange } from './usePlannerSessions'

type Tab = 'today' | 'week' | 'month'

type Editor = { mode: 'new'; start: SessionFormStart } | { mode: 'edit'; session: StudySession }

interface Message {
  tone: 'info' | 'error'
  text: string
}

// How long a deleted session waits, hidden, before the delete is sent.
export const undoDelayMs = 8000
// The weeks ahead kept loaded for the next session and the suggested sessions.
const upcomingDays = 27
const headingId = 'planner-title'

// Whole weeks around the month that holds the day, as the Month view shows it.
function monthRange(day: string): DayRange {
  const first = `${day.slice(0, 7)}-01`
  const nextFirst = `${addDays(first, 31).slice(0, 7)}-01`
  return { from: weekStartOf(first), to: addDays(weekStartOf(addDays(nextFirst, -1)), 6) }
}

// A new session today starts at the next half hour; on other days at 16:00, after school.
function defaultStartTime(day: string, today: string, now: Date): string {
  if (day !== today) return '16:00'
  const next = Math.ceil(((minutesOfDay(saClock(now)) ?? 0) + 1) / 30) * 30
  return clockText(Math.min(next, 23 * 60 + 30))
}

function focusById(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus())
}

export function PlannerScreen() {
  const { t } = useI18n()
  const track = useTrack()
  const [params, setParams] = useSearchParams()
  const profile = useLearnerProfile()
  const now = new Date()
  const today = useSouthAfricanToday()
  const [tab, setTab] = useState<Tab>('today')
  const [anchor, setAnchor] = useState(today)
  // "Continue practice" on a subject goal opens the add form with that subject.
  const subjectParam = params.get('subject')
  const [editor, setEditor] = useState<Editor | null>(() =>
    subjectParam === null
      ? null
      : {
          mode: 'new',
          start: {
            day: today,
            startTime: defaultStartTime(today, today, now),
            subjectId: subjectParam,
          },
        },
  )
  const [message, setMessage] = useState<Message | null>(null)
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<StudySession | null>(null)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const [acceptingAll, setAcceptingAll] = useState(false)
  const [starterBusy, setStarterBusy] = useState(false)
  const [starterEmpty, setStarterEmpty] = useState<StarterPlanEmptyReason | null>(null)
  // The delete waiting for its undo time: the time left, and the running timer unless paused.
  const deleteTimer = useRef<{
    session: StudySession
    timer: ReturnType<typeof setTimeout> | null
    remaining: number
    startedAt: number
  }>(null)
  // A control to focus once the next render has drawn it, such as a restored session.
  const focusAfterRender = useRef<string | null>(null)

  const subjects = profile.status === 'ready' ? profile.profile.subjects : []
  const text = useSessionText(subjects)
  const viewAnchor = tab === 'today' ? today : anchor
  const store = usePlannerSessions(monthRange(viewAnchor), {
    from: today,
    to: addDays(today, upcomingDays),
  })

  const visible = store.sessions.filter((session) => !hidden.has(session.id))
  const counted = visible.filter(occupiesTime)
  const proposals = visible
    .filter(isProposal)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
  const next = nextSession(counted, now)

  function showError(error: unknown) {
    setMessage({
      tone: 'error',
      text: t('planner.saveFailed', { reason: t(errorMessageKey(errorCodeOf(error))) }),
    })
  }

  function openNew(day: string, subjectId: string | null = null) {
    setMessage(null)
    setEditor({
      mode: 'new',
      start: { day, startTime: defaultStartTime(day, today, new Date()), subjectId },
    })
  }

  // The form has read the subject, so the address no longer needs it.
  useEffect(() => {
    if (subjectParam === null) return
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('subject')
        return next
      },
      { replace: true },
    )
  }, [subjectParam, setParams])

  function closeEditor() {
    setEditor(null)
    focusById(headingId)
  }

  // A saved session is shown in a view that holds its day.
  function reveal(day: string) {
    if (tab === 'today' && day !== today) setTab('week')
    if (day !== today || tab !== 'today') setAnchor(day)
  }

  async function save(changes: StudySessionChanges) {
    setMessage(null)
    if (editor?.mode === 'edit') {
      const saved = await store.update(editor.session.id, changes)
      setMessage({ tone: 'info', text: t('planner.updated') })
      reveal(saDay(saved.startsAt))
    } else {
      const { activity, startsAt, durationMinutes } = changes
      if (activity === undefined || startsAt === undefined || durationMinutes === undefined) {
        throw new AppError('invalid_input')
      }
      const created = await store.create({
        subjectId: changes.subjectId ?? null,
        activity,
        startsAt,
        durationMinutes,
        notes: changes.notes ?? null,
      })
      setMessage({ tone: 'info', text: t('planner.added') })
      reveal(saDay(created.startsAt))
    }
    closeEditor()
  }

  async function toggle(session: StudySession, completed: boolean) {
    setMessage(null)
    try {
      const result = await store.toggle(session, completed)
      const counts = { done: result.sessionsDoneToday, total: result.sessionsToday }
      const lines = [t(completed ? 'planner.completed' : 'planner.uncompleted', counts)]
      if (completed && result.milestone) {
        lines.push(t('streak.milestone', { days: result.milestone }))
      } else if (completed && result.streak.current > 0) {
        lines.push(t('streak.days', { days: result.streak.current }))
      }
      setMessage({ tone: 'info', text: lines.join(' ') })
    } catch (error) {
      if (errorCodeOf(error) === 'not_allowed') {
        setMessage({
          tone: 'error',
          text: t(completed ? 'planner.completeLater' : 'planner.undoNotAllowed'),
        })
      } else showError(error)
    }
  }

  async function commitDelete(session: StudySession) {
    try {
      await store.remove(session.id)
    } catch (error) {
      showError(error)
    } finally {
      setHidden((current) => {
        const next = new Set(current)
        next.delete(session.id)
        return next
      })
    }
  }

  // The session disappears at once and the delete is sent only when the undo time is over,
  // so Undo never has to rebuild a session (its source, status and streak stay as they were).
  // The time stops while the Undo toast has focus or the pointer is over it.
  function runDeleteTimer() {
    const waiting = deleteTimer.current
    if (!waiting || waiting.timer !== null) return
    const { session } = waiting
    waiting.startedAt = Date.now()
    waiting.timer = setTimeout(() => {
      deleteTimer.current = null
      setPendingDelete(null)
      void commitDelete(session)
    }, waiting.remaining)
  }

  function holdDeleteTimer(held: boolean) {
    const waiting = deleteTimer.current
    if (!waiting) return
    if (!held) return runDeleteTimer()
    if (waiting.timer === null) return
    clearTimeout(waiting.timer)
    waiting.timer = null
    waiting.remaining = Math.max(0, waiting.remaining - (Date.now() - waiting.startedAt))
  }

  function requestDelete(session: StudySession) {
    const waiting = deleteTimer.current
    if (waiting) {
      if (waiting.timer !== null) clearTimeout(waiting.timer)
      void commitDelete(waiting.session)
    }
    setEditor(null)
    setMessage(null)
    setHidden((current) => new Set(current).add(session.id))
    setPendingDelete(session)
    deleteTimer.current = { session, timer: null, remaining: undoDelayMs, startedAt: Date.now() }
    runDeleteTimer()
  }

  function undoDelete() {
    const waiting = deleteTimer.current
    if (!waiting) return
    if (waiting.timer !== null) clearTimeout(waiting.timer)
    deleteTimer.current = null
    setPendingDelete(null)
    setHidden((current) => {
      const next = new Set(current)
      next.delete(waiting.session.id)
      return next
    })
    setMessage({ tone: 'info', text: t('planner.restored') })
    focusAfterRender.current = sessionDeleteId(waiting.session.id)
  }

  useEffect(() => {
    const id = focusAfterRender.current
    if (id === null) return
    const control = document.getElementById(id)
    if (!control) return
    focusAfterRender.current = null
    control.focus()
  })

  // Leaving the Planner sends a delete that is still waiting.
  const latestCommit = useRef(commitDelete)
  useEffect(() => {
    latestCommit.current = commitDelete
  })
  useEffect(
    () => () => {
      const waiting = deleteTimer.current
      if (!waiting) return
      if (waiting.timer !== null) clearTimeout(waiting.timer)
      void latestCommit.current(waiting.session)
    },
    [],
  )

  function startNext(session: StudySession) {
    track({
      name: 'study_session_started',
      props: session.subjectId ? { subject_id: session.subjectId } : {},
    })
    const day = saDay(session.startsAt)
    if (day === today) setTab('today')
    else {
      setTab('week')
      setAnchor(day)
    }
    setHighlightedId(session.id)
    setMessage({ tone: 'info', text: t('planner.next.started') })
    focusById(sessionCheckboxId(session.id))
  }

  async function accept(session: StudySession) {
    setMessage(null)
    try {
      await store.accept(session.id)
      setMessage({ tone: 'info', text: t('planner.proposals.accepted') })
    } catch (error) {
      showError(error)
    }
  }

  async function reject(session: StudySession) {
    setMessage(null)
    try {
      await store.reject(session.id)
      setMessage({ tone: 'info', text: t('planner.proposals.rejected') })
    } catch (error) {
      showError(error)
    }
  }

  // One call per session, as accept_session_proposal takes one at a time.
  async function acceptAll() {
    setMessage(null)
    setAcceptingAll(true)
    let accepted = 0
    try {
      for (const session of proposals) {
        await store.accept(session.id)
        accepted += 1
      }
      setMessage({ tone: 'info', text: t('planner.proposals.acceptedAll', { count: accepted }) })
    } catch (error) {
      showError(error)
    } finally {
      setAcceptingAll(false)
    }
  }

  async function createStarterPlan() {
    setMessage(null)
    setStarterEmpty(null)
    setStarterBusy(true)
    try {
      const preferences = await store.studyPreferences()
      const week = starterWeek(preferences, subjects, new Date(), counted)
      if (week.emptyReason) {
        setStarterEmpty(week.emptyReason)
        return
      }
      await store.createStarterPlan(week.slots)
      setMessage({ tone: 'info', text: t('planner.starter.created') })
      focusById(suggestedHeadingId)
    } catch (error) {
      showError(error)
    } finally {
      setStarterBusy(false)
    }
  }

  const listProps: SessionListProps = {
    today,
    pending: store.pending,
    text,
    highlightedId,
    onToggle: toggle,
    onEdit: (session) => {
      setMessage(null)
      setEditor({ mode: 'edit', session })
    },
    onDelete: requestDelete,
    onAdd: (day) => openNew(day),
  }

  const emptyKey = starterEmpty ? starterPlanEmptyKeys[starterEmpty] : null
  const ready = store.load.status === 'ready'
  const empty = ready && visible.length === 0

  return (
    <div className="flex flex-col gap-4 pb-16 lg:pb-20">
      <h1 id={headingId} tabIndex={-1} className="text-2xl font-bold text-navy">
        {t('nav.planner')}
      </h1>

      <div role="status" aria-live="polite" className="empty:hidden">
        {message?.tone === 'info' && (
          <p className="rounded-2xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900">
            {message.text}
          </p>
        )}
      </div>
      {message?.tone === 'error' && <Notice tone="error">{message.text}</Notice>}

      {editor ? (
        <SessionForm
          key={editor.mode === 'edit' ? editor.session.id : 'new'}
          initial={editor.mode === 'edit' ? editor.session : undefined}
          start={
            editor.mode === 'new'
              ? editor.start
              : { day: today, startTime: '16:00', subjectId: null }
          }
          subjects={subjects}
          existing={counted}
          text={text}
          onSave={save}
          onDelete={requestDelete}
          onCancel={closeEditor}
        />
      ) : (
        <>
          {store.load.status === 'loading' && <LoadingCard />}
          {store.load.status === 'error' && (
            <LoadError message={t('planner.loadError')} onRetry={store.retry} />
          )}

          {empty && (
            <Card className="flex flex-col items-start gap-3">
              <h2 className="text-lg font-bold">{t('planner.empty.title')}</h2>
              <p className="text-navy/80">{t('planner.empty.body')}</p>
              {emptyKey && isMessageKey(emptyKey) && (
                <Notice className="self-stretch">
                  <span>{t(emptyKey)}</span>
                  {starterEmpty === 'no_subjects' && (
                    <Link
                      to="/app/profile"
                      className="mt-1 flex min-h-11 items-center font-bold text-indigo underline underline-offset-2"
                    >
                      {t('planner.starter.editProfile')}
                    </Link>
                  )}
                </Notice>
              )}
              <div className="flex flex-col gap-3 self-stretch sm:flex-row sm:self-start">
                <Button variant="gold" busy={starterBusy} onClick={createStarterPlan}>
                  {t('planner.empty.action')}
                </Button>
                <Button variant="secondary" onClick={() => openNew(today)}>
                  {t('planner.empty.addOwn')}
                </Button>
              </div>
            </Card>
          )}

          {ready && !empty && (
            <>
              <NextSessionCard
                next={next}
                today={today}
                text={text}
                onStart={startNext}
                onAdd={() => openNew(today)}
              />
              {proposals.length > 0 && (
                <SuggestedSessions
                  proposals={proposals}
                  pending={store.pending}
                  acceptingAll={acceptingAll}
                  text={text}
                  onAccept={accept}
                  onReject={reject}
                  onAcceptAll={acceptAll}
                />
              )}
              <Tabs
                label={t('planner.tabs')}
                options={[
                  { value: 'today', label: t('planner.tab.today') },
                  { value: 'week', label: t('planner.tab.week') },
                  { value: 'month', label: t('planner.tab.month') },
                ]}
                selected={tab}
                onChange={setTab}
              >
                {!store.viewReady && <LoadingLine />}
                {tab === 'today' && <TodayView sessions={counted} {...listProps} />}
                {tab === 'week' && (
                  <WeekView
                    sessions={counted}
                    anchor={anchor}
                    onAnchorChange={setAnchor}
                    {...listProps}
                  />
                )}
                {tab === 'month' && (
                  <MonthView
                    sessions={visible}
                    anchor={anchor}
                    onAnchorChange={setAnchor}
                    {...listProps}
                  />
                )}
              </Tabs>
            </>
          )}
        </>
      )}

      <UndoToast
        message={pendingDelete ? t('planner.deleted') : null}
        openKey={pendingDelete?.id ?? null}
        undoLabel={t('planner.undo')}
        undoDescription={t('planner.undoLabel')}
        onUndo={undoDelete}
        onHoldChange={holdDeleteTimer}
      />
    </div>
  )
}

function LoadingLine() {
  const { t } = useI18n()
  return (
    <p role="status" className="mb-3 text-sm font-semibold text-navy/70">
      {t('common.loading')}
    </p>
  )
}
