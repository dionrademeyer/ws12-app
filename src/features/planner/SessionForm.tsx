import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { errorCodeOf } from '../../data/errors'
import type { SubjectSummary } from '../../data/learner'
import type { StudySession, StudySessionChanges } from '../../data/productivity'
import {
  plannerActivityKeys,
  sessionLimits,
  validateSessionDraft,
  type PlannerSession,
  type SessionDraft,
  type SessionField,
} from '../../domain/planner'
import { saClock, saDay } from '../../domain/saTime'
import { errorMessageKey } from '../../i18n/errorMessages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { Notice } from '../../ui/Notice'
import { TextField } from '../../ui/TextField'
import { useFocusFirstError } from '../../ui/useFocusFirstError'
import type { useSessionText } from './sessionText'

export interface SessionFormStart {
  day: string
  startTime: string
  subjectId: string | null
}

interface SessionFormProps {
  initial?: StudySession
  start: SessionFormStart
  subjects: SubjectSummary[]
  existing: readonly PlannerSession[]
  text: ReturnType<typeof useSessionText>
  onSave: (changes: StudySessionChanges) => Promise<void>
  onDelete?: (session: StudySession) => void
  onCancel: () => void
}

const defaultMinutes = 45

export function SessionForm({
  initial,
  start,
  subjects,
  existing,
  text,
  onSave,
  onDelete,
  onCancel,
}: SessionFormProps) {
  const { t, language } = useI18n()
  const headingId = useId()
  const subjectFieldId = useId()
  const notesId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const done = initial?.status === 'completed'
  const [subjectId, setSubjectId] = useState(
    initial ? (initial.subjectId ?? '') : (start.subjectId ?? ''),
  )
  const [activity, setActivity] = useState(initial ? text.activityText(initial.activity) : '')
  const [day, setDay] = useState(initial ? saDay(initial.startsAt) : start.day)
  const [startTime, setStartTime] = useState(initial ? saClock(initial.startsAt) : start.startTime)
  const [duration, setDuration] = useState(String(initial?.durationMinutes ?? defaultMinutes))
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [errors, setErrors] = useState<Partial<Record<SessionField, string>>>({})
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [formRef, focusFirstError] = useFocusFirstError<HTMLFormElement>()

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  // A subject from the address (Goals, "Continue practice") counts only if it is the learner's.
  const chosenSubject =
    subjectId &&
    (subjectId === initial?.subjectId || subjects.some((entry) => entry.id === subjectId))
      ? subjectId
      : null
  const minutes = /^\d+$/.test(duration.trim()) ? Number(duration.trim()) : null
  const draft: SessionDraft = {
    id: initial?.id,
    subjectId: chosenSubject,
    activity,
    day,
    startTime,
    durationMinutes: minutes,
    notes,
  }
  const check = validateSessionDraft(draft, existing)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaveError(null)
    const found: Partial<Record<SessionField, string>> = {}
    for (const error of check.errors) found[error.field] ??= t(error.key)
    setErrors(found)
    if (!check.valid || !check.startsAt || minutes === null) return focusFirstError()
    setSaving(true)
    const cleanNotes = notes.trim() || null
    // A completed session keeps everything but its notes (the server refuses other changes).
    const changes: StudySessionChanges = done
      ? { notes: cleanNotes }
      : {
          subjectId: chosenSubject,
          activity: text.activityToSave(activity),
          startsAt: check.startsAt,
          durationMinutes: minutes,
          notes: cleanNotes,
        }
    try {
      await onSave(changes)
    } catch (error) {
      setSaveError(t('planner.saveFailed', { reason: t(errorMessageKey(errorCodeOf(error))) }))
      setSaving(false)
    }
  }

  const overlapText = check.overlaps
    .map((session) => `${text.label(session)} (${text.timeRange(session)})`)
    .join(', ')

  return (
    <form
      ref={formRef}
      aria-labelledby={headingId}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-5 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-navy/5"
    >
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-xl font-bold">
        {initial ? t('planner.form.editTitle') : t('planner.form.addTitle')}
      </h2>
      {done && <Notice>{t('planner.form.completedHint')}</Notice>}
      <div className="flex flex-col gap-1">
        <label htmlFor={subjectFieldId} className="font-semibold">
          {t('planner.form.subject')}
        </label>
        <select
          id={subjectFieldId}
          value={subjectId}
          disabled={done}
          onChange={(event) => setSubjectId(event.target.value)}
          className="min-h-12 w-full rounded-2xl border-2 border-navy/20 bg-white px-4 text-base disabled:bg-mist"
        >
          <option value="">{t('planner.form.noSubject')}</option>
          {subjects.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name[language]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <TextField
          label={t('planner.form.activity')}
          hint={t('planner.form.activityHint')}
          value={activity}
          maxLength={sessionLimits.maxActivityLength}
          disabled={done}
          onChange={(event) => setActivity(event.target.value)}
          error={errors.activity}
        />
        {!done && (
          <div className="flex flex-wrap gap-2">
            {plannerActivityKeys.map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={activity === t(key)}
                onClick={() => setActivity(t(key))}
                className={`min-h-11 rounded-full border-2 px-4 text-sm font-semibold ${
                  activity === t(key)
                    ? 'border-indigo bg-indigo text-white'
                    : 'border-navy/20 bg-white text-navy hover:border-indigo/60'
                }`}
              >
                {t(key)}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 min-[400px]:grid-cols-2 md:grid-cols-3">
        <TextField
          label={t('planner.form.day')}
          type="date"
          value={day}
          disabled={done}
          onChange={(event) => setDay(event.target.value)}
          error={errors.day}
        />
        <TextField
          label={t('planner.form.startTime')}
          type="time"
          value={startTime}
          disabled={done}
          onChange={(event) => setStartTime(event.target.value)}
          error={errors.startTime}
        />
        <TextField
          label={t('planner.form.duration')}
          inputMode="numeric"
          value={duration}
          disabled={done}
          onChange={(event) => setDuration(event.target.value)}
          error={errors.durationMinutes}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={notesId} className="font-semibold">
          {t('planner.form.notes')}
        </label>
        <textarea
          id={notesId}
          rows={3}
          value={notes}
          maxLength={sessionLimits.maxNotesLength + 100}
          aria-invalid={errors.notes ? true : undefined}
          aria-describedby={errors.notes ? `${notesId}-error` : undefined}
          onChange={(event) => setNotes(event.target.value)}
          className={`w-full rounded-2xl border-2 bg-white px-4 py-3 text-base text-navy ${
            errors.notes ? 'border-red-700' : 'border-navy/20'
          }`}
        />
        {errors.notes && (
          <p id={`${notesId}-error`} className="text-sm font-medium text-red-700">
            {errors.notes}
          </p>
        )}
      </div>
      <div role="status" className="empty:hidden">
        {!done && check.overlaps.length > 0 && (
          <p className="rounded-2xl bg-cream px-4 py-3 text-sm font-semibold text-navy">
            {t('planner.form.overlap', { sessions: overlapText })}
          </p>
        )}
      </div>
      {saveError && <Notice tone="error">{saveError}</Notice>}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" busy={saving}>
          {t('planner.form.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          {t('common.cancel')}
        </Button>
        {initial && onDelete && (
          <Button
            variant="secondary"
            className="text-red-800 ring-red-700/30 hover:bg-red-50 sm:ml-auto"
            onClick={() => onDelete(initial)}
            disabled={saving}
          >
            {t('planner.form.delete')}
          </Button>
        )}
      </div>
    </form>
  )
}
