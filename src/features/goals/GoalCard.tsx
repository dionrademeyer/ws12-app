import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { errorCodeOf } from '../../data/errors'
import { goalProgress, isMarkGoal, validateGoalDraft, type Goal } from '../../domain/goals'
import { daysBetween } from '../../domain/nextWin'
import { errorMessageKey } from '../../i18n/errorMessages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Notice } from '../../ui/Notice'
import { ProgressBar } from '../../ui/ProgressBar'
import { TextField } from '../../ui/TextField'
import { formatDate } from '../../ui/formatDate'
import { numberText, parseNumber, valuesKey } from './goalText'

interface GoalCardProps {
  goal: Goal
  subjectName: string | null
  today: string
  // The goal behind the screen's next action, with its button highlighted.
  isNext: boolean
  busy: boolean
  onPractice: (goal: Goal) => void
  onProgress: (goal: Goal, currentValue: number) => Promise<void>
  onEdit: (goal: Goal) => void
  onStatus: (goal: Goal, status: Goal['status']) => void
  onDelete: (goal: Goal) => void
}

const smallButton =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-indigo hover:bg-indigo/5 disabled:opacity-60'

export function GoalCard({
  goal,
  subjectName,
  today,
  isNext,
  busy,
  onPractice,
  onProgress,
  onEdit,
  onStatus,
  onDelete,
}: GoalCardProps) {
  const { t, language } = useI18n()
  const titleId = useId()
  const [updating, setUpdating] = useState(false)
  const { percent } = goalProgress(goal)
  const active = goal.status === 'active'
  const values = t(valuesKey(goal), {
    current: goal.currentValue,
    target: goal.targetValue ?? '',
  })
  const daysLeft = goal.deadline ? daysBetween(today, goal.deadline) : null

  let deadlineText = t('goals.deadline.none')
  if (goal.deadline && daysLeft !== null) {
    const date = formatDate(goal.deadline, language)
    if (daysLeft < 0) deadlineText = t('goals.deadline.passed', { date })
    else if (daysLeft === 0) deadlineText = t('goals.deadline.today')
    else if (daysLeft === 1) deadlineText = t('goals.deadline.oneDay', { date })
    else deadlineText = t('goals.deadline.days', { date, days: daysLeft })
  }

  // Subject goals open practice in the Planner; the others update their progress.
  const practises = goal.type === 'subject' && goal.subjectId !== null

  return (
    <article
      aria-labelledby={titleId}
      className={`flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ${
        isNext ? 'ring-2 ring-gold' : 'ring-navy/5'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {isNext && (
          <span className="rounded-full bg-gold px-3 py-0.5 font-bold text-navy">
            {t('goals.nextUp')}
          </span>
        )}
        {!active && (
          <span className="rounded-full bg-navy/5 px-3 py-0.5 font-bold text-navy">
            {t(goal.status === 'completed' ? 'goals.status.completed' : 'goals.status.archived')}
          </span>
        )}
        <span className="text-navy/75">{deadlineText}</span>
      </div>
      <h3 id={titleId} className="text-lg leading-snug font-bold break-words">
        {goal.title}
      </h3>
      {subjectName && <p className="-mt-2 text-sm text-navy/75">{subjectName}</p>}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="font-semibold">{values}</p>
          {percent !== null && (
            <p className="text-sm font-bold text-indigo">{t('goals.percent', { percent })}</p>
          )}
        </div>
        {percent !== null && (
          <ProgressBar
            value={percent}
            max={100}
            label={t('goals.progressLabel', { goal: goal.title })}
            valueText={t('goals.percent', { percent })}
          />
        )}
      </div>

      {updating ? (
        <ProgressForm
          goal={goal}
          today={today}
          onCancel={() => setUpdating(false)}
          onSave={async (value) => {
            await onProgress(goal, value)
            setUpdating(false)
          }}
        />
      ) : (
        active && (
          <div className="flex flex-col gap-2 min-[400px]:flex-row min-[400px]:flex-wrap">
            {practises && (
              <Button
                variant={isNext ? 'gold' : 'primary'}
                className="min-h-11 px-5"
                onClick={() => onPractice(goal)}
              >
                {t('goals.action.practice')}
              </Button>
            )}
            <Button
              variant={practises ? 'secondary' : isNext ? 'gold' : 'primary'}
              className="min-h-11 px-5"
              onClick={() => setUpdating(true)}
            >
              {t('goals.action.update')}
            </Button>
          </div>
        )
      )}

      <div className="-mx-3 flex flex-wrap items-center border-t border-navy/10 pt-2">
        {active ? (
          <>
            <button
              type="button"
              className={smallButton}
              disabled={busy}
              aria-label={t('goals.action.completeLabel', { goal: goal.title })}
              onClick={() => onStatus(goal, 'completed')}
            >
              <Icon name="check" className="h-5 w-5" />
              {t('goals.action.complete')}
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={busy}
              aria-label={t('goals.action.archiveLabel', { goal: goal.title })}
              onClick={() => onStatus(goal, 'archived')}
            >
              {t('goals.action.archive')}
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={busy}
              aria-label={t('goals.action.editLabel', { goal: goal.title })}
              onClick={() => onEdit(goal)}
            >
              <Icon name="edit" className="h-5 w-5" />
              {t('goals.action.edit')}
            </button>
          </>
        ) : (
          <button
            type="button"
            className={smallButton}
            disabled={busy}
            aria-label={t('goals.action.reopenLabel', { goal: goal.title })}
            onClick={() => onStatus(goal, 'active')}
          >
            {t('goals.action.reopen')}
          </button>
        )}
        <button
          type="button"
          className={`${smallButton} text-red-800 hover:bg-red-50`}
          disabled={busy}
          aria-label={t('goals.action.deleteLabel', { goal: goal.title })}
          onClick={() => onDelete(goal)}
        >
          <Icon name="trash" className="h-5 w-5" />
          {t('goals.action.delete')}
        </button>
      </div>
    </article>
  )
}

interface ProgressFormProps {
  goal: Goal
  today: string
  onSave: (value: number) => Promise<void>
  onCancel: () => void
}

function ProgressForm({ goal, today, onSave, onCancel }: ProgressFormProps) {
  const { t } = useI18n()
  const inputRef = useRef<HTMLDivElement>(null)
  const [value, setValue] = useState(numberText(goal.currentValue))
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    inputRef.current?.querySelector('input')?.focus()
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const currentValue = parseNumber(value)
    // Only the current value is checked here; the rest of the goal is not being changed.
    const check = validateGoalDraft(
      {
        type: goal.type,
        subjectId: goal.subjectId,
        title: goal.title,
        currentValue,
        targetValue: goal.targetValue,
        deadline: '',
      },
      today,
    )
    const found = check.errors.find((entry) => entry.field === 'currentValue')
    setSaveError(null)
    if (found || currentValue === null) {
      setError(t(found?.key ?? 'goals.error.currentInvalid'))
      inputRef.current?.querySelector('input')?.focus()
      return
    }
    setError(null)
    setSaving(true)
    try {
      await onSave(currentValue)
    } catch (failure) {
      setSaveError(t('goals.saveFailed', { reason: t(errorMessageKey(errorCodeOf(failure))) }))
      setSaving(false)
    }
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3 rounded-2xl bg-mist p-4">
      <div ref={inputRef}>
        <TextField
          label={
            isMarkGoal(goal.type) ? t('goals.progress.markLabel') : t('goals.progress.countLabel')
          }
          inputMode="decimal"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          error={error}
        />
      </div>
      {saveError && <Notice tone="error">{saveError}</Notice>}
      <div className="flex flex-col gap-2 min-[400px]:flex-row">
        <Button type="submit" busy={saving} className="min-h-11 px-5">
          {t('goals.progress.save')}
        </Button>
        <Button variant="secondary" className="min-h-11 px-5" onClick={onCancel} disabled={saving}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}
