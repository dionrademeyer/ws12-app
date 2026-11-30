import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSession } from '../../auth/useSession'
import { UnreadCountContext, type UnreadCount } from './unreadCount'

interface UnreadCountProviderProps {
  children: ReactNode
  // Screens that load the dashboard summary pass its count instead of asking again.
  skipFetch: boolean
  // Changes on every navigation, so the badge is fresh on each screen.
  refreshKey: string
}

export function UnreadCountProvider({ children, skipFetch, refreshKey }: UnreadCountProviderProps) {
  const { repository } = useSession()
  const [count, setCount] = useState<number | null>(null)

  useEffect(() => {
    if (!repository || skipFetch) return
    let active = true
    repository.getUnreadNotificationCount().then(
      (next) => active && setCount(next),
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [repository, skipFetch, refreshKey])

  const value = useMemo<UnreadCount>(() => ({ count, setCount }), [count])
  return <UnreadCountContext.Provider value={value}>{children}</UnreadCountContext.Provider>
}
