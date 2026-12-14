import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { errorCodeOf } from '../../data/errors'
import type { SubjectSummary } from '../../data/learner'
import { markKinds, type MarkKind, type SubjectMarkInput } from '../../data/progress'
import { markErrorKeys, validateMarkDraft, type MarkField } from '../../domain/progress'
import { addDays } from '../../domain/saTime'
import { errorMessageKey } from '../../i18n/errorMessages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { ChoiceChips } from '../../ui/ChoiceChips'
import { Notice } from '../../ui/Notice'
import { TextField } from '../../ui/TextField'
import { useFocusFirstError } from '../../ui/useFocusFirstError'

interface MarkFormProps {
  subjects: SubjectSummary[]
  initialSubjectId: string | null
  today: string
  onSave: (input: SubjectMarkInput) => Promise<void>
  onCancel: () => void
}

export function MarkForm({ subjects, initialSubjectId, today, onSave, onCancel }: MarkFormProps) {
  const { t, language } = useI18n()
  const headingId = useId()
  const subjectFieldId = useId()
  const subjectErrorId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [subjectId, setSubjectId] = useState(initialSubjectId ?? '')
  const [mark, setMark] = useState('')
  const [kind, setKind] = useState<MarkKind>('test')
  const [recordedOn, setRecordedOn] = useState(today)
  const [errors, setErrors] = useState<MarkField[]>([])
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [formRef, focusFirstError] = useFocusFirstError<HTMLFormElement>()

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  const errorText = (field: MarkField) => (errors.includes(field) ? t(markErrorKeys[field]) : null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaveError(null)
    const check = validateMarkDraft(
      { subjectId, mark, recordedOn },
      today,
      subjects.map((subject) => subject.id),
    )
    setErrors(check.errors)
    if (check.errors.length > 0 || check.mark === null) return focusFirstError()
    setSaving(true)
    try {
      await onSave({ subjectId, mark: check.mark, kind, recordedOn })
    } catch (error) {
      setSaveError(
        t('progress.mark.saveFailed', { reason: t(errorMessageKey(errorCodeOf(error))) }),
      )
      setSaving(false)
    }
  }

  const subjectError = errorText('subjectId')

  return (
    <form
      ref={formRef}
      aria-labelledby={headingId}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-5 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-navy/5"
    >
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-xl font-bold">
        {t('progress.mark.title')}
      </h2>
      <div className="flex flex-col gap-1">
        <label htmlFor={subjectFieldId} className="font-semibold">
          {t('progress.mark.subject')}
        </label>
        <select
          id={subjectFieldId}
          value={subjectId}
          onChange={(event) => setSubjectId(event.target.value)}
          aria-invalid={subjectError ? true : undefined}
          aria-describedby={subjectError ? subjectErrorId : undefined}
          className={`min-h-12 w-full rounded-2xl border-2 bg-white px-4 text-base text-navy ${
            subjectError ? 'border-red-700' : 'border-navy/20'
          }`}
        >
          <option value="">{t('progress.mark.chooseSubject')}</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name[language]}
            </option>
          ))}
        </select>
        {subjectError && (
          <p id={subjectErrorId} className="text-sm font-medium text-red-700">
            {subjectError}
          </p>
        )}
      </div>
      <TextField
        label={t('progress.mark.mark')}
        inputMode="decimal"
        autoComplete="off"
        value={mark}
        onChange={(event) => setMark(event.target.value)}
        error={errorText('mark')}
      />
      <ChoiceChips
        legend={t('progress.mark.kind')}
        single
        options={markKinds.map((value) => ({ value, label: t(`progress.mark.kind.${value}`) }))}
        selected={[kind]}
        onChange={([next]) => next && setKind(next)}
      />
      <TextField
        label={t('progress.mark.date')}
        type="date"
        min={addDays(today, -730)}
        max={today}
        value={recordedOn}
        onChange={(event) => setRecordedOn(event.target.value)}
        error={errorText('recordedOn')}
      />
      <p className="text-sm text-navy/75">{t('progress.mark.privacy')}</p>
      {saveError && <Notice tone="error">{saveError}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" busy={saving}>
          {t('progress.mark.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}
