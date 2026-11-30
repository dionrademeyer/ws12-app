import { createContext, useContext } from 'react'

export interface UnreadCount {
  // Null until the first count arrives, or when it could not be loaded.
  count: number | null
  setCount: (count: number) => void
}

export const UnreadCountContext = createContext<UnreadCount>({
  count: null,
  setCount: () => undefined,
})

export function useUnreadCount(): UnreadCount {
  return useContext(UnreadCountContext)
}
