import { streakMilestones, type StreakSummary } from '../data/dashboard'
import { AppError } from '../data/errors'
import { localClock } from '../domain/nextWin'
import { addDays, demoActivityDays, demoLongestStreak } from './thabo'

// The run of active days that ends today, or yesterday when today has no activity yet.
function currentStreak(active: Set<string>, today: string): number {
  let day = active.has(today) ? today : addDays(today, -1)
  let length = 0
  while (active.has(day)) {
    length += 1
    day = addDays(day, -1)
  }
  return length
}

export interface DemoStreak {
  summary(): StreakSummary
  // Records study for a ticked task or completed session (for example "task:1") and returns
  // the milestone it reached, if this run has not celebrated it yet.
  record(key: string): number | null
  // Takes back study recorded today; study from an earlier day stays (not_allowed).
  remove(key: string): void
}

// The demo's streak engine, shared by tasks and sessions as on the server: the same activity
// days, one celebration per run of days, and untick only on the day of the tick.
export function createDemoStreak(now: () => Date): DemoStreak {
  const today = () => localClock(now()).today
  const activity = new Set(demoActivityDays(today()))
  const recordedOn = new Map<string, string>()
  let celebrated: { milestone: number; runStart: string } | null = null
  let longest = demoLongestStreak

  return {
    summary() {
      const day = today()
      const monday = addDays(day, 1 - localClock(now()).weekday)
      return {
        current: currentStreak(activity, day),
        longest,
        lastActiveOn: [...activity].sort().at(-1) ?? null,
        week: Array.from({ length: 7 }, (_, index) => activity.has(addDays(monday, index))),
      }
    },

    record(key) {
      const day = today()
      activity.add(day)
      recordedOn.set(key, day)
      const after = currentStreak(activity, day)
      longest = Math.max(longest, after)
      const runStart = addDays(day, 1 - after)
      const reached = streakMilestones.find((mark) => mark === after)
      const alreadyCelebrated =
        celebrated !== null &&
        celebrated.runStart === runStart &&
        reached !== undefined &&
        celebrated.milestone >= reached
      if (!reached || alreadyCelebrated) return null
      celebrated = { milestone: reached, runStart }
      return reached
    },

    remove(key) {
      const day = today()
      if (recordedOn.get(key) !== day) throw new AppError('not_allowed')
      recordedOn.delete(key)
      if (![...recordedOn.values()].includes(day)) activity.delete(day)
    },
  }
}
