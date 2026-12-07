import { useCallback } from 'react'
import { useSession } from '../../auth/useSession'
import { AppError } from '../../data/errors'
import type { GoalChanges, GoalInput } from '../../data/productivity'
import { useRepositoryQuery, type QueryState } from '../../data/useRepositoryQuery'
import type { Goal } from '../../domain/goals'

export interface Goals {
  state: QueryState<Goal[]>
  retry: () => void
  create: (input: GoalInput) => Promise<Goal>
  update: (goalId: string, changes: GoalChanges) => Promise<Goal>
  remove: (goalId: string) => Promise<void>
}

// The learner's goals with loading, error and retry, kept in step after each change.
export function useGoals(): Goals {
  const { repository } = useSession()
  const { state, retry, updateData } = useRepositoryQuery((source) => source.listGoals())

  const create = useCallback(
    async (input: GoalInput) => {
      if (!repository) throw new AppError('not_signed_in')
      const goal = await repository.createGoal(input)
      updateData((goals) => [...goals, goal])
      return goal
    },
    [repository, updateData],
  )

  const update = useCallback(
    async (goalId: string, changes: GoalChanges) => {
      if (!repository) throw new AppError('not_signed_in')
      const goal = await repository.updateGoal(goalId, changes)
      updateData((goals) => goals.map((entry) => (entry.id === goalId ? goal : entry)))
      return goal
    },
    [repository, updateData],
  )

  const remove = useCallback(
    async (goalId: string) => {
      if (!repository) throw new AppError('not_signed_in')
      await repository.deleteGoal(goalId)
      updateData((goals) => goals.filter((entry) => entry.id !== goalId))
    },
    [repository, updateData],
  )

  return { state, retry, create, update, remove }
}
