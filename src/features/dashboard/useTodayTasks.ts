import { useCallback, useEffect, useState } from 'react'
import { useSession } from '../../auth/useSession'
import type { StudyTask, StudyTaskInput, TaskCompletion } from '../../data/dashboard'
import { AppError, errorCodeOf } from '../../data/errors'
import type { QueryState } from '../../data/useRepositoryQuery'

export interface TodayTasks {
  state: QueryState<StudyTask[]>
  // Tasks with a tick or untick on its way to the server.
  pending: ReadonlySet<string>
  retry: () => void
  toggle: (task: StudyTask, done: boolean) => Promise<TaskCompletion>
  add: (input: StudyTaskInput) => Promise<StudyTask>
  update: (taskId: string, input: StudyTaskInput) => Promise<StudyTask>
  remove: (taskId: string) => Promise<void>
}

// Today's tasks, loaded once the day is known. Ticks show straight away and are put back
// if the server refuses them.
export function useTodayTasks(today: string | null): TodayTasks {
  const { repository } = useSession()
  const [state, setState] = useState<QueryState<StudyTask[]>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    if (!repository || !today) return
    let active = true
    repository.listTasks(today).then(
      (data) => active && setState({ status: 'ready', data }),
      (error: unknown) => active && setState({ status: 'error', code: errorCodeOf(error) }),
    )
    return () => {
      active = false
    }
  }, [repository, today, attempt])

  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  const edit = useCallback((change: (tasks: StudyTask[]) => StudyTask[]) => {
    setState((current) =>
      current.status === 'ready' ? { status: 'ready', data: change(current.data) } : current,
    )
  }, [])

  const replace = useCallback(
    (taskId: string, patch: Partial<StudyTask>) =>
      edit((tasks) => tasks.map((task) => (task.id === taskId ? { ...task, ...patch } : task))),
    [edit],
  )

  const setBusy = useCallback((taskId: string, busy: boolean) => {
    setPending((current) => {
      const next = new Set(current)
      if (busy) next.add(taskId)
      else next.delete(taskId)
      return next
    })
  }, [])

  const toggle = useCallback(
    async (task: StudyTask, done: boolean) => {
      if (!repository) throw new AppError('not_signed_in')
      setBusy(task.id, true)
      replace(task.id, { completedAt: done ? new Date().toISOString() : null })
      try {
        const result = await repository.completeTask(task.id, done)
        replace(task.id, { completedAt: result.completedAt })
        return result
      } catch (error) {
        replace(task.id, { completedAt: task.completedAt })
        throw error
      } finally {
        setBusy(task.id, false)
      }
    },
    [repository, replace, setBusy],
  )

  const add = useCallback(
    async (input: StudyTaskInput) => {
      if (!repository || !today) throw new AppError('not_signed_in')
      const created = await repository.addTask(today, input)
      edit((tasks) => [...tasks, created])
      return created
    },
    [repository, today, edit],
  )

  const update = useCallback(
    async (taskId: string, input: StudyTaskInput) => {
      if (!repository) throw new AppError('not_signed_in')
      const saved = await repository.updateTask(taskId, input)
      replace(taskId, saved)
      return saved
    },
    [repository, replace],
  )

  const remove = useCallback(
    async (taskId: string) => {
      if (!repository) throw new AppError('not_signed_in')
      await repository.deleteTask(taskId)
      edit((tasks) => tasks.filter((task) => task.id !== taskId))
    },
    [repository, edit],
  )

  return {
    state: repository ? state : { status: 'error', code: 'not_signed_in' },
    pending,
    retry,
    toggle,
    add,
    update,
    remove,
  }
}
