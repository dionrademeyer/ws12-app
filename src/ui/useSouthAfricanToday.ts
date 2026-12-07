import { useEffect, useState } from 'react'
import { localClock } from '../domain/nextWin'
import { addDays, saTimestamp } from '../domain/saTime'

const today = () => localClock(new Date()).today

// Today's South African calendar day, kept current: it moves on at South African midnight, and
// is checked again when the learner comes back to the tab (timers can sleep on a phone).
export function useSouthAfricanToday(): string {
  const [day, setDay] = useState(today)

  useEffect(() => {
    const untilMidnight = Date.parse(saTimestamp(addDays(day, 1), '00:00')) - Date.now()
    const timer = setTimeout(() => setDay(today()), Math.max(0, untilMidnight))
    const onVisible = () => {
      if (document.visibilityState === 'visible') setDay(today())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [day])

  return day
}
