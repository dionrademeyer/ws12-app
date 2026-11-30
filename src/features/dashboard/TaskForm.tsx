import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { StudyTask, StudyTaskInput } from '../../data/dashboard'
import { errorCodeOf } from '../../data/errors'
import type { SubjectSummary } from '../../data/learner'
import { errorMessageKey } from '../../i18n/errorMessages'
import type { MessageKey } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { Notice } from '../../ui/Notice'
import { TextField } from '../../ui/TextField'

interface TaskFormProps {
  heading: string
  initial?: StudyTask
  subjects: SubjectSummary[]
  onSave: (input: StudyTaskInput) => Promise<void>
  onCancel: () => void
}

type FieldErrors = Partial<Record<'title' | 'end', MessageKey>>

function check(input: StudyTaskInput): FieldErrors {
  const errors: FieldErrors = {}
  if (!input.title.trim()) errors.title = 'plan.titleRequired'
  if (input.endTime && !input.startTime) errors.end = 'plan.endNeedsStart'
  else if (input.startTime && input.endTime && input.endTime <= input.startTime) {
    errors.end = 'plan.endBeforeStart'
  }
  return errors
}

export function TaskForm({ heading, initial, subjects, onSave, onCancel }: TaskFormProps) {
  const { t, language } = useI18n()
  const headingId = useId()
  const subjectId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [subject, setSubject] = useState(initial?.subjectId ?? '')
  const [start, setStart] = useState(initial?.startTime ?? '')
  const [end, setEnd] = useState(initial?.endTime ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [saveError, setSaveError] = useState<MessageKey | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    formRef.current?.querySelector('input')?.focus()
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const input: StudyTaskInput = {
      title: title.trim(),
      subjectId: subject || null,
      startTime: start || null,
      endTime: end || null,
    }
    const found = check(input)
    setErrors(found)
    setSaveError(null)
    if (Object.keys(found).length > 0) return
    setSaving(true)
    try {
      await onSave(input)
    } catch (error) {
      setSaveError(errorMessageKey(errorCodeOf(error)))
      setSaving(false)
    }
  }

  return (
    <form
      ref={formRef}
      aria-labelledby={headingId}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-2xl bg-mist p-4"
    >
      <h3 id={headingId} className="text-lg font-bold">
        {heading}
      </h3>
      <TextField
        label={t('plan.taskName')}
        hint={t('plan.taskNameHint')}
        value={title}
        maxLength={200}
        onChange={(event) => setTitle(event.target.value)}
        error={errors.title ? t(errors.title) : null}
      />
      <div className="flex flex-col gap-1">
        <label htmlFor={subjectId} className="font-semibold">
          {t('plan.subject')}
        </label>
        <select
          id={subjectId}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          className="min-h-12 w-full rounded-2xl border-2 border-navy/20 bg-white px-4 text-base"
        >
          <option value="">{t('plan.noSubject')}</option>
          {subjects.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name[language]}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-1 gap-4 min-[400px]:grid-cols-2">
        <TextField
          label={t('plan.start')}
          type="time"
          value={start}
          onChange={(event) => setStart(event.target.value)}
        />
        <TextField
          label={t('plan.end')}
          type="time"
          value={end}
          onChange={(event) => setEnd(event.target.value)}
          error={errors.end ? t(errors.end) : null}
        />
      </div>
      {saveError && <Notice tone="error">{t('plan.saveFailed', { reason: t(saveError) })}</Notice>}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" busy={saving}>
          {t('plan.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}
