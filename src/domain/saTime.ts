// Calendar days and clock times in South African time. South Africa has kept UTC+2 all year,
// with no daylight saving, so a fixed offset gives the same answer as Intl with
// Africa/Johannesburg (see localClock in nextWin.ts) and also works in the other direction.

import { daysBetween } from './nextWin'

const offsetMinutes = 120
const offsetText = '+02:00'
const dayMs = 86_400_000
const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/
const clockTime = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isDay(value: string): boolean {
  return daysBetween(value, value) === 0
}

export function isClockTime(value: string): boolean {
  return clockTime.test(value)
}

// Minutes after midnight for a time such as 18:30, or null when it is not HH:MM.
export function minutesOfDay(time: string): number | null {
  const found = clockTime.exec(time)
  return found ? Number(found[1]) * 60 + Number(found[2]) : null
}

export function clockText(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  return `${String(hours).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

// The instant for a South African day and time, as an ISO string with the +02:00 offset.
export function saTimestamp(day: string, time: string): string {
  return `${day}T${time}:00${offsetText}`
}

function shifted(instant: Date | string): Date {
  const time = typeof instant === 'string' ? Date.parse(instant) : instant.getTime()
  return new Date(time + offsetMinutes * 60_000)
}

// The South African calendar day of an instant, YYYY-MM-DD.
export function saDay(instant: Date | string): string {
  return shifted(instant).toISOString().slice(0, 10)
}

// The South African clock time of an instant, HH:MM.
export function saClock(instant: Date | string): string {
  return shifted(instant).toISOString().slice(11, 16)
}

export function addDays(day: string, days: number): string {
  const found = isoDay.exec(day)
  if (!found) throw new RangeError(`not a calendar day: ${day}`)
  const time = Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3])) + days * dayMs
  return new Date(time).toISOString().slice(0, 10)
}

// 1 is Monday and 7 is Sunday, as in learner_preferences.study_days.
export function isoWeekday(day: string): number {
  return ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1
}

// The Monday of the week (Monday to Sunday) that holds the day.
export function weekStartOf(day: string): string {
  return addDays(day, 1 - isoWeekday(day))
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
