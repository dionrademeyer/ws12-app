import { useCallback, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import type { StudyTask, StudyTaskInput } from '../../data/dashboard'
import type { SubjectSummary } from '../../data/learner'
import type { QueryState } from '../../data/useRepositoryQuery'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { Icon } from '../../ui/Icon'
import { InlineError, SkeletonLines } from '../../ui/LoadStates'
import { Notice } from '../../ui/Notice'
import { ProgressBar } from '../../ui/ProgressBar'
import { TaskForm } from './TaskForm'

export const todayPlanHeadingId = 'today-plan-title'

// Product Bible 3.5: the dashboard shows up to four tasks, the rest open on request.
export const planPreviewSize = 4

export interface PlanMessage {
  text: string
  tone: 'info' | 'error'
}

interface TodayPlanProps {
  state: QueryState<StudyTask[]>
  subjects: SubjectSummary[]
  pending: ReadonlySet<string>
  message: PlanMessage | null
  adding: boolean
  onAddingChange: (adding: boolean) => void
  onRetry: () => void
  onToggle: (task: StudyTask, done: boolean) => void
  onAdd: (input: StudyTaskInput) => Promise<void>
  onUpdate: (taskId: string, input: StudyTaskInput) => Promise<void>
  onDelete: (task: StudyTask) => Promise<void>
}

export function TodayPlan({
  state,
  subjects,
  pending,
  message,
  adding,
  onAddingChange,
  onRetry,
  onToggle,
  onAdd,
  onUpdate,
  onDelete,
}: TodayPlanProps) {
  const { t, language } = useI18n()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<StudyTask | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const checkboxPrefix = useId()
  const listId = useId()

  const cancelDelete = useCallback(() => setDeleting(null), [])

  const subjectName = (id: string | null) =>
    subjects.find((entry) => entry.id === id)?.name[language] ?? null

  async function confirmDelete() {
    if (!deleting) return
    setDeleteBusy(true)
    try {
      await onDelete(deleting)
    } finally {
      setDeleteBusy(false)
      setDeleting(null)
    }
  }

  const tasks = state.status === 'ready' ? state.data : []
  const done = tasks.filter((task) => task.completedAt).length
  const canCollapse = tasks.length > planPreviewSize
  const shownTasks = expanded ? tasks : tasks.slice(0, planPreviewSize)

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={todayPlanHeadingId} tabIndex={-1} className="text-xl font-bold">
          {t('plan.title')}
        </h2>
        {state.status === 'ready' && tasks.length > 0 && !adding && (
          <Button
            variant="secondary"
            className="min-h-11 px-4 text-sm"
            onClick={() => onAddingChange(true)}
          >
            <Icon name="plus" className="h-5 w-5" />
            {t('plan.add')}
          </Button>
        )}
      </div>

      <div role="status" aria-live="polite" className="empty:hidden">
        {message?.tone === 'info' && (
          <p className="rounded-2xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900">
            {message.text}
          </p>
        )}
      </div>
      {message?.tone === 'error' && <Notice tone="error">{message.text}</Notice>}

      {state.status === 'loading' && <SkeletonLines lines={4} />}
      {state.status === 'error' && <InlineError message={t('plan.loadError')} onRetry={onRetry} />}

      {state.status === 'ready' && tasks.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold">
            {t('plan.progress', { done, total: tasks.length })}
          </p>
          <ProgressBar
            value={done}
            max={tasks.length}
            label={t('plan.progressLabel')}
            valueText={t('plan.progress', { done, total: tasks.length })}
          />
        </div>
      )}

      {state.status === 'ready' && tasks.length === 0 && !adding && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-lg font-semibold">{t('plan.emptyTitle')}</p>
          <p className="text-navy/80">{t('plan.emptyBody')}</p>
          <Button onClick={() => onAddingChange(true)}>{t('plan.emptyAction')}</Button>
        </div>
      )}

      {tasks.length > 0 && (
        <ul id={listId} className="flex flex-col divide-y divide-navy/10">
          {shownTasks.map((task) => {
            if (task.id === editingId) {
              return (
                <li key={task.id} className="py-3">
                  <TaskForm
                    heading={t('plan.editTitle')}
                    initial={task}
                    subjects={subjects}
                    onCancel={() => setEditingId(null)}
                    onSave={async (input) => {
                      await onUpdate(task.id, input)
                      setEditingId(null)
                    }}
                  />
                </li>
              )
            }
            const isDone = task.completedAt !== null
            const busy = pending.has(task.id)
            const subject = subjectName(task.subjectId)
            const checkboxId = `${checkboxPrefix}-${task.id}`
            return (
              <li key={task.id} className="flex items-start gap-2 py-2">
                <label
                  htmlFor={checkboxId}
                  className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-start gap-3 py-1"
                >
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={isDone}
                    aria-busy={busy || undefined}
                    onChange={(event) => {
                      if (!busy) onToggle(task, event.target.checked)
                    }}
                    className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer accent-indigo"
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span
                      className={`font-semibold break-words ${isDone ? 'text-navy/70 line-through' : ''}`}
                    >
                      {task.title}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-navy/75">
                      {subject && <span>{subject}</span>}
                      {task.startTime && (
                        <span>
                          {task.endTime
                            ? t('plan.timeRange', { start: task.startTime, end: task.endTime })
                            : task.startTime}
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                          isDone ? 'bg-emerald-100 text-emerald-900' : 'bg-navy/5 text-navy'
                        }`}
                      >
                        {isDone ? t('plan.done') : t('plan.toDo')}
                      </span>
                    </span>
                  </span>
                </label>
                <div className="flex shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditingId(task.id)}
                    aria-label={t('plan.editTask', { task: task.title })}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-navy/75 hover:bg-navy/5"
                  >
                    <Icon name="edit" className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(task)}
                    aria-label={t('plan.deleteTask', { task: task.title })}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-navy/75 hover:bg-red-50 hover:text-red-800"
                  >
                    <Icon name="trash" className="h-5 w-5" />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {canCollapse && (
        <Button
          variant="secondary"
          className="min-h-11 self-start px-4 text-sm"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t('plan.showFewer') : t('plan.showAll', { total: tasks.length })}
        </Button>
      )}

      {state.status === 'ready' && adding && (
        <TaskForm
          heading={t('plan.addTitle')}
          subjects={subjects}
          onCancel={() => onAddingChange(false)}
          onSave={async (input) => {
            await onAdd(input)
            // A new task joins the end of the list, so open the list to show it.
            if (tasks.length >= planPreviewSize) setExpanded(true)
            onAddingChange(false)
          }}
        />
      )}

      <Link
        to="/app/planner"
        className="inline-flex min-h-11 items-center gap-2 self-start font-semibold text-indigo underline-offset-4 hover:underline"
      >
        {t('plan.viewAll')}
        <Icon name="arrow" className="h-5 w-5" />
      </Link>

      {deleting && (
        <ConfirmDialog
          title={t('plan.deleteTitle')}
          confirmLabel={t('plan.delete')}
          cancelLabel={t('common.cancel')}
          tone="danger"
          busy={deleteBusy}
          onConfirm={confirmDelete}
          onCancel={cancelDelete}
        >
          {deleting.completedAt ? t('plan.deleteDoneBody') : t('plan.deleteBody')}
        </ConfirmDialog>
      )}
    </Card>
  )
}
