import { useCallback, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { errorCodeOf } from '../../data/errors'
import type { GoalInput } from '../../data/productivity'
import { useLearnerProfile } from '../../data/useLearnerProfile'
import { closestDeadlineGoal, groupGoalsByType, type Goal } from '../../domain/goals'
import { errorMessageKey } from '../../i18n/errorMessages'
import type { MessageKey } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { Icon } from '../../ui/Icon'
import { LoadError } from '../../ui/LoadStates'
import { Notice } from '../../ui/Notice'
import { GoalCard } from './GoalCard'
import { GoalForm } from './GoalForm'
import { useGoals } from './useGoals'
import { useSouthAfricanToday } from '../../ui/useSouthAfricanToday'

type Editor = { mode: 'new' } | { mode: 'edit'; goal: Goal } | null

interface Message {
  tone: 'info' | 'error'
  text: string
}

const statusMessages: Record<Goal['status'], MessageKey> = {
  completed: 'goals.completed',
  archived: 'goals.archived',
  active: 'goals.reopened',
}

function GoalsSkeleton() {
  const { t } = useI18n()
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">{t('common.loading')}</span>
      {[0, 1].map((index) => (
        <div key={index} className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-sm">
          <div className="h-4 w-1/3 animate-pulse rounded-full bg-navy/10 motion-reduce:animate-none" />
          <div className="h-6 w-2/3 animate-pulse rounded-full bg-navy/10 motion-reduce:animate-none" />
          <div className="h-2.5 w-full animate-pulse rounded-full bg-navy/10 motion-reduce:animate-none" />
          <div className="h-11 w-40 animate-pulse rounded-full bg-navy/10 motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  )
}

export function GoalsScreen() {
  const { t, language } = useI18n()
  const navigate = useNavigate()
  const profile = useLearnerProfile()
  const goals = useGoals()
  const [editor, setEditor] = useState<Editor>(null)
  const [message, setMessage] = useState<Message | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Goal | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [showFinished, setShowFinished] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const finishedId = useId()
  const today = useSouthAfricanToday()

  const subjects = profile.status === 'ready' ? profile.profile.subjects : []
  const subjectName = (id: string | null) =>
    subjects.find((entry) => entry.id === id)?.name[language] ?? null

  const showError = useCallback(
    (error: unknown) =>
      setMessage({
        tone: 'error',
        text: t('goals.saveFailed', { reason: t(errorMessageKey(errorCodeOf(error))) }),
      }),
    [t],
  )

  function closeEditor() {
    setEditor(null)
    requestAnimationFrame(() => headingRef.current?.focus())
  }

  async function save(input: GoalInput) {
    setMessage(null)
    if (editor?.mode === 'edit') {
      await goals.update(editor.goal.id, input)
      setMessage({ tone: 'info', text: t('goals.saved') })
    } else {
      await goals.create(input)
      setMessage({ tone: 'info', text: t('goals.created') })
    }
    closeEditor()
  }

  async function changeStatus(goal: Goal, status: Goal['status']) {
    setMessage(null)
    setBusyId(goal.id)
    try {
      await goals.update(goal.id, { status })
      setMessage({ tone: 'info', text: t(statusMessages[status]) })
    } catch (error) {
      showError(error)
    } finally {
      setBusyId(null)
    }
  }

  async function saveProgress(goal: Goal, currentValue: number) {
    setMessage(null)
    await goals.update(goal.id, { currentValue })
    setMessage({ tone: 'info', text: t('goals.progressSaved') })
  }

  async function confirmDelete() {
    if (!deleting) return
    setDeleteBusy(true)
    setMessage(null)
    try {
      await goals.remove(deleting.id)
      setMessage({ tone: 'info', text: t('goals.deleted') })
    } catch (error) {
      showError(error)
    } finally {
      setDeleteBusy(false)
      setDeleting(null)
    }
  }

  const cancelDelete = useCallback(() => setDeleting(null), [])

  const practise = (goal: Goal) =>
    navigate(`/app/planner?subject=${encodeURIComponent(goal.subjectId ?? '')}`)

  const all = goals.state.status === 'ready' ? goals.state.data : []
  const open = all.filter((goal) => goal.status === 'active')
  const finished = all.filter((goal) => goal.status !== 'active')
  const next = closestDeadlineGoal(open, today)

  const card = (goal: Goal) => (
    <li key={goal.id}>
      <GoalCard
        goal={goal}
        subjectName={subjectName(goal.subjectId)}
        today={today}
        isNext={next?.goal.id === goal.id}
        busy={busyId === goal.id}
        onPractice={practise}
        onProgress={saveProgress}
        onEdit={(chosen) => setEditor({ mode: 'edit', goal: chosen })}
        onStatus={changeStatus}
        onDelete={setDeleting}
      />
    </li>
  )

  const ready = goals.state.status === 'ready'

  return (
    <div className="flex flex-col gap-4 pb-20 lg:pb-24">
      <div className="flex flex-col gap-1">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-navy">
          {t('nav.goals')}
        </h1>
        <p className="text-navy/80">{t('goals.intro')}</p>
      </div>

      <div role="status" aria-live="polite" className="empty:hidden">
        {message?.tone === 'info' && (
          <p className="rounded-2xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900">
            {message.text}
          </p>
        )}
      </div>
      {message?.tone === 'error' && <Notice tone="error">{message.text}</Notice>}

      {editor ? (
        <GoalForm
          key={editor.mode === 'edit' ? editor.goal.id : 'new'}
          initial={editor.mode === 'edit' ? editor.goal : undefined}
          subjects={subjects}
          today={today}
          onSave={save}
          onCancel={closeEditor}
        />
      ) : (
        <>
          {goals.state.status === 'loading' && <GoalsSkeleton />}
          {goals.state.status === 'error' && (
            <LoadError message={t('goals.loadError')} onRetry={goals.retry} />
          )}

          {ready && all.length === 0 && (
            <Card className="flex flex-col items-start gap-3">
              <h2 className="text-lg font-bold">{t('goals.empty.title')}</h2>
              <p className="text-navy/80">{t('goals.empty.body')}</p>
              <Button variant="gold" onClick={() => setEditor({ mode: 'new' })}>
                {t('goals.empty.action')}
              </Button>
            </Card>
          )}

          {groupGoalsByType(open).map((group) => (
            <section key={group.type} aria-labelledby={`goals-${group.type}`}>
              <h2 id={`goals-${group.type}`} className="mb-3 text-lg font-bold">
                {t(`goals.type.${group.type}`)}
              </h2>
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">{group.goals.map(card)}</ul>
            </section>
          ))}

          {finished.length > 0 && (
            <section className="flex flex-col gap-3">
              <Button
                variant="secondary"
                className="min-h-11 self-start px-4 text-sm"
                aria-expanded={showFinished}
                aria-controls={finishedId}
                onClick={() => setShowFinished((value) => !value)}
              >
                {showFinished
                  ? t('goals.finished.hide')
                  : t('goals.finished.show', { count: finished.length })}
              </Button>
              <div id={finishedId} hidden={!showFinished}>
                <h2 className="mb-3 text-lg font-bold">{t('goals.finished.title')}</h2>
                <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">{finished.map(card)}</ul>
              </div>
            </section>
          )}

          {ready && all.length > 0 && (
            <Button
              variant="gold"
              onClick={() => setEditor({ mode: 'new' })}
              className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 min-h-14 shadow-lg lg:right-8 lg:bottom-8"
            >
              <Icon name="plus" className="h-5 w-5" />
              {t('goals.new')}
            </Button>
          )}
        </>
      )}

      {deleting && (
        <ConfirmDialog
          title={t('goals.delete.title')}
          confirmLabel={t('goals.action.delete')}
          cancelLabel={t('common.cancel')}
          tone="danger"
          busy={deleteBusy}
          onConfirm={confirmDelete}
          onCancel={cancelDelete}
        >
          {t('goals.delete.body')}
        </ConfirmDialog>
      )}
    </div>
  )
}
