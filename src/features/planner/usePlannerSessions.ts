import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSession } from '../../auth/useSession'
import { AppError, errorCodeOf, type ErrorCode } from '../../data/errors'
import type {
  SessionCompletion,
  StarterSlot,
  StudyPreferences,
  StudySession,
  StudySessionChanges,
  StudySessionInput,
} from '../../data/productivity'
import { saDay } from '../../domain/saTime'

export interface DayRange {
  from: string
  to: string
}

export type PlannerLoad =
  { status: 'loading' } | { status: 'ready' } | { status: 'error'; code: ErrorCode }

export interface PlannerSessions {
  // Loading covers the first load; later range changes keep the sessions already shown.
  load: PlannerLoad
  // True once the sessions for the current view range have arrived.
  viewReady: boolean
  sessions: StudySession[]
  pending: ReadonlySet<string>
  retry: () => void
  create: (input: StudySessionInput) => Promise<StudySession>
  update: (sessionId: string, changes: StudySessionChanges) => Promise<StudySession>
  remove: (sessionId: string) => Promise<void>
  toggle: (session: StudySession, completed: boolean) => Promise<SessionCompletion>
  accept: (sessionId: string) => Promise<StudySession>
  reject: (sessionId: string) => Promise<void>
  createStarterPlan: (slots: StarterSlot[]) => Promise<StudySession[]>
  studyPreferences: () => Promise<StudyPreferences>
}

const rangeKey = (range: DayRange) => `${range.from}:${range.to}`

function inRange(session: StudySession, range: DayRange): boolean {
  const day = saDay(session.startsAt)
  return day >= range.from && day <= range.to
}

// The Planner's sessions for the view on screen and the weeks ahead (for the next session and
// the suggested sessions), kept in one store so every view agrees after a change.
export function usePlannerSessions(view: DayRange, upcoming: DayRange): PlannerSessions {
  const { repository } = useSession()
  const [store, setStore] = useState<ReadonlyMap<string, StudySession>>(new Map())
  const [load, setLoad] = useState<PlannerLoad>({ status: 'loading' })
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const viewKey = rangeKey(view)
  const { from: viewFrom, to: viewTo } = view
  const { from: upcomingFrom, to: upcomingTo } = upcoming

  useEffect(() => {
    if (!repository) return
    let active = true
    const ranges: DayRange[] = [
      { from: viewFrom, to: viewTo },
      { from: upcomingFrom, to: upcomingTo },
    ]
    Promise.all(ranges.map((range) => repository.listSessions(range.from, range.to))).then(
      (results) => {
        if (!active) return
        setStore((current) => {
          const next = new Map(current)
          for (const [id, session] of current) {
            if (ranges.some((range) => inRange(session, range))) next.delete(id)
          }
          for (const session of results.flat()) next.set(session.id, session)
          return next
        })
        setLoadedKey(rangeKey({ from: viewFrom, to: viewTo }))
        setLoad({ status: 'ready' })
      },
      (error: unknown) => {
        if (active) setLoad({ status: 'error', code: errorCodeOf(error) })
      },
    )
    return () => {
      active = false
    }
  }, [repository, viewFrom, viewTo, upcomingFrom, upcomingTo, attempt])

  const retry = useCallback(() => {
    setLoad({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  const put = useCallback((session: StudySession) => {
    setStore((current) => new Map(current).set(session.id, session))
  }, [])

  const drop = useCallback((sessionId: string) => {
    setStore((current) => {
      const next = new Map(current)
      next.delete(sessionId)
      return next
    })
  }, [])

  const setBusy = useCallback((sessionId: string, busy: boolean) => {
    setPending((current) => {
      const next = new Set(current)
      if (busy) next.add(sessionId)
      else next.delete(sessionId)
      return next
    })
  }, [])

  const need = useCallback(() => {
    if (!repository) throw new AppError('not_signed_in')
    return repository
  }, [repository])

  const create = useCallback(
    async (input: StudySessionInput) => {
      const session = await need().createSession(input)
      put(session)
      return session
    },
    [need, put],
  )

  const update = useCallback(
    async (sessionId: string, changes: StudySessionChanges) => {
      const session = await need().updateSession(sessionId, changes)
      put(session)
      return session
    },
    [need, put],
  )

  const remove = useCallback(
    async (sessionId: string) => {
      await need().deleteSession(sessionId)
      drop(sessionId)
    },
    [need, drop],
  )

  // The tick shows straight away and is put back if the server refuses it.
  const toggle = useCallback(
    async (session: StudySession, completed: boolean) => {
      const source = need()
      setBusy(session.id, true)
      put({
        ...session,
        status: completed ? 'completed' : 'planned',
        completedAt: completed ? new Date().toISOString() : null,
      })
      try {
        const result = await source.completeSession(session.id, completed)
        put({ ...session, status: result.status, completedAt: result.completedAt })
        return result
      } catch (error) {
        put(session)
        throw error
      } finally {
        setBusy(session.id, false)
      }
    },
    [need, put, setBusy],
  )

  const accept = useCallback(
    async (sessionId: string) => {
      const source = need()
      setBusy(sessionId, true)
      try {
        const session = await source.acceptProposal(sessionId)
        put(session)
        return session
      } finally {
        setBusy(sessionId, false)
      }
    },
    [need, put, setBusy],
  )

  const reject = useCallback(
    async (sessionId: string) => {
      const source = need()
      setBusy(sessionId, true)
      try {
        await source.rejectProposal(sessionId)
        drop(sessionId)
      } finally {
        setBusy(sessionId, false)
      }
    },
    [need, drop, setBusy],
  )

  // A new starter plan replaces the template proposals still waiting, as the server does.
  const createStarterPlan = useCallback(
    async (slots: StarterSlot[]) => {
      const created = await need().createStarterPlan(slots)
      setStore((current) => {
        const next = new Map(current)
        for (const [id, session] of current) {
          if (session.source === 'template' && session.status === 'proposed') next.delete(id)
        }
        for (const session of created) next.set(session.id, session)
        return next
      })
      return created
    },
    [need],
  )

  const studyPreferences = useCallback(() => need().getStudyPreferences(), [need])

  const sessions = useMemo(() => [...store.values()], [store])

  return {
    load: repository ? load : { status: 'error', code: 'not_signed_in' },
    viewReady: loadedKey === viewKey,
    sessions,
    pending,
    retry,
    create,
    update,
    remove,
    toggle,
    accept,
    reject,
    createStarterPlan,
    studyPreferences,
  }
}
