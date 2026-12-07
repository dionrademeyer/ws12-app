import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { errorCodeOf } from '../../data/errors'
import type { SubjectSummary } from '../../data/learner'
import type { GoalInput } from '../../data/productivity'
import {
  goalTypes,
  isMarkGoal,
  validateGoalDraft,
  type Goal,
  type GoalDraft,
  type GoalType,
} from '../../domain/goals'
import { errorMessageKey } from '../../i18n/errorMessages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { ChoiceChips } from '../../ui/ChoiceChips'
import { Notice } from '../../ui/Notice'
import { TextField } from '../../ui/TextField'
import { useFocusFirstError } from '../../ui/useFocusFirstError'
import { numberText, parseNumber, type GoalFieldErrors } from './goalText'

interface GoalFormProps {
  initial?: Goal
  subjects: SubjectSummary[]
  today: string
  onSave: (input: GoalInput) => Promise<void>
  onCancel: () => void
}

// A subject goal needs its subject; an exam goal may name one. Other goals have none.
function subjectChoice(type: GoalType): 'required' | 'optional' | 'none' {
  if (type === 'subject') return 'required'
  return type === 'exam' ? 'optional' : 'none'
}

export function GoalForm({ initial, subjects, today, onSave, onCancel }: GoalFormProps) {
  const { t, language } = useI18n()
  const headingId = useId()
  const subjectFieldId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [type, setType] = useState<GoalType>(initial?.type ?? 'subject')
  const [subjectId, setSubjectId] = useState(initial?.subjectId ?? '')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [current, setCurrent] = useState(numberText(initial?.currentValue ?? null))
  const [target, setTarget] = useState(numberText(initial?.targetValue ?? null))
  const [deadline, setDeadline] = useState(initial?.deadline ?? '')
  const [errors, setErrors] = useState<GoalFieldErrors>({})
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [formRef, focusFirstError] = useFocusFirstError<HTMLFormElement>()

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  const subjectMode = subjectChoice(type)
  const mark = isMarkGoal(type)
  const draft: GoalDraft = {
    type,
    subjectId: subjectMode === 'none' ? null : subjectId || null,
    title,
    currentValue: parseNumber(current),
    targetValue: parseNumber(target),
    deadline,
  }
  const check = validateGoalDraft(draft, today)
  // A goal whose deadline has passed can still be edited without moving the deadline.
  const keptOldDeadline = initial !== undefined && deadline === (initial.deadline ?? '')
  const blocking = check.errors.filter(
    (error) => !(keptOldDeadline && error.key === 'goals.error.deadlinePast'),
  )

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaveError(null)
    const found: GoalFieldErrors = {}
    for (const error of blocking) found[error.field] ??= t(error.key)
    setErrors(found)
    if (blocking.length > 0) return focusFirstError()
    setSaving(true)
    try {
      await onSave({
        type,
        subjectId: draft.subjectId,
        title: title.trim(),
        currentValue: draft.currentValue ?? 0,
        targetValue: draft.targetValue,
        deadline: deadline || null,
      })
    } catch (error) {
      setSaveError(t('goals.saveFailed', { reason: t(errorMessageKey(errorCodeOf(error))) }))
      setSaving(false)
    }
  }

  return (
    <form
      ref={formRef}
      aria-labelledby={headingId}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-5 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-navy/5"
    >
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-xl font-bold">
        {initial ? t('goals.form.editTitle') : t('goals.form.newTitle')}
      </h2>
      <ChoiceChips
        legend={t('goals.form.type')}
        single
        options={goalTypes.map((value) => ({ value, label: t(`goals.type.${value}`) }))}
        selected={[type]}
        onChange={([next]) => next && setType(next)}
      />
      {subjectMode !== 'none' && (
        <div className="flex flex-col gap-1">
          <label htmlFor={subjectFieldId} className="font-semibold">
            {subjectMode === 'required' ? t('goals.form.subject') : t('goals.form.subjectOptional')}
          </label>
          <select
            id={subjectFieldId}
            value={subjectId}
            aria-invalid={errors.subjectId ? true : undefined}
            aria-describedby={errors.subjectId ? `${subjectFieldId}-error` : undefined}
            onChange={(event) => setSubjectId(event.target.value)}
            className={`min-h-12 w-full rounded-2xl border-2 bg-white px-4 text-base ${
              errors.subjectId ? 'border-red-700' : 'border-navy/20'
            }`}
          >
            <option value="">
              {subjectMode === 'required'
                ? t('goals.form.chooseSubject')
                : t('goals.form.noSubject')}
            </option>
            {subjects.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name[language]}
              </option>
            ))}
          </select>
          {errors.subjectId && (
            <p id={`${subjectFieldId}-error`} className="text-sm font-medium text-red-700">
              {errors.subjectId}
            </p>
          )}
        </div>
      )}
      <TextField
        label={t('goals.form.title')}
        hint={t('goals.form.titleHint')}
        value={title}
        maxLength={200}
        onChange={(event) => setTitle(event.target.value)}
        error={errors.title}
      />
      <div className="grid grid-cols-1 gap-4 min-[400px]:grid-cols-2">
        <TextField
          label={mark ? t('goals.form.currentMark') : t('goals.form.current')}
          hint={mark ? undefined : t('goals.form.countHint')}
          inputMode="decimal"
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          error={errors.currentValue}
        />
        <TextField
          label={mark ? t('goals.form.targetMark') : t('goals.form.target')}
          hint={mark ? undefined : t('goals.form.countHint')}
          inputMode="decimal"
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          error={errors.targetValue}
        />
      </div>
      <div role="status" className="empty:hidden">
        {check.lowerTargetWarning && (
          <p className="rounded-2xl bg-cream px-4 py-3 text-sm font-semibold text-navy">
            {t('goals.warning.lowerTarget')}
          </p>
        )}
      </div>
      <TextField
        label={t('goals.form.deadline')}
        type="date"
        min={today}
        value={deadline}
        onChange={(event) => setDeadline(event.target.value)}
        error={errors.deadline}
      />
      {saveError && <Notice tone="error">{saveError}</Notice>}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" busy={saving}>
          {t('goals.form.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}
