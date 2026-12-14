import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useSession } from '../auth/useSession'
import type { ClientEvent } from '../domain/analytics'

// Keys already recorded in this visit, so a screen that renders again does not count twice.
const recordedOnce = new Set<string>()

// Records analytics events (Product Bible 10.1) without waiting on them: a failed event, for
// example before parental consent, is dropped and never shown to the learner. The demo records
// nothing.
export function useTrack(): (event: ClientEvent) => void {
  const { repository } = useSession()
  return useCallback(
    (event: ClientEvent) => {
      if (!repository || repository.isDemo) return
      repository.trackEvent(event).catch(() => undefined)
    },
    [repository],
  )
}

// Records an event once per visit for each key, for things that are shown rather than done,
// such as a Next Win or a tip. Nothing is recorded while the event is null.
export function useTrackOnce(event: ClientEvent | null, key: string | null): void {
  const track = useTrack()
  // The key stands for the event, so a new event object with the same key changes nothing.
  const latest = useRef(event)
  useLayoutEffect(() => {
    latest.current = event
  })
  useEffect(() => {
    const current = latest.current
    if (!current || !key || recordedOnce.has(key)) return
    recordedOnce.add(key)
    track(current)
  }, [key, track])
}

// Lets tests start each case with a fresh visit.
export function resetTrackedOnce(): void {
  recordedOnce.clear()
}
