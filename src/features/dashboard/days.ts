// Monday is 0 and Sunday is 6, for a calendar day such as 2026-11-30.
export function weekdayIndex(day: string): number {
  return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7
}
