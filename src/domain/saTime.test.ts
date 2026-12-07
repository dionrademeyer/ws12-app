import { describe, expect, it } from 'vitest'
import { localClock } from './nextWin'
import {
  addDays,
  clockText,
  isClockTime,
  isDay,
  isoWeekday,
  minutesOfDay,
  saClock,
  saDay,
  saTimestamp,
  weekStartOf,
} from './saTime'

describe('South African time', () => {
  it('matches Intl with Africa/Johannesburg around midnight and across the year', () => {
    const instants = [
      '2027-01-01T21:59:00Z',
      '2027-01-01T22:00:00Z',
      '2027-03-28T01:30:00Z',
      '2027-06-30T23:59:00Z',
      '2027-10-31T00:30:00Z',
      '2027-12-31T22:30:00Z',
    ]
    for (const instant of instants) {
      expect(saDay(instant)).toBe(localClock(new Date(instant)).today)
      expect(Number(saClock(instant).slice(0, 2))).toBe(localClock(new Date(instant)).hour)
    }
  })

  it('reads 22:30 UTC as the next South African day', () => {
    expect(saDay('2027-05-09T22:30:00Z')).toBe('2027-05-10')
    expect(saClock('2027-05-09T22:30:00Z')).toBe('00:30')
  })

  it('builds a timestamp with the +02:00 offset', () => {
    const stamp = saTimestamp('2027-05-10', '18:00')
    expect(stamp).toBe('2027-05-10T18:00:00+02:00')
    expect(new Date(stamp).toISOString()).toBe('2027-05-10T16:00:00.000Z')
  })

  it('finds weekdays and the Monday of a week', () => {
    expect(isoWeekday('2027-05-10')).toBe(1)
    expect(isoWeekday('2027-05-16')).toBe(7)
    expect(weekStartOf('2027-05-16')).toBe('2027-05-10')
    expect(weekStartOf('2027-05-10')).toBe('2027-05-10')
    expect(weekStartOf('2027-01-01')).toBe('2026-12-28')
  })

  it('adds days across months and leap years', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31')
  })

  it('checks days and clock times', () => {
    expect(isDay('2027-02-29')).toBe(false)
    expect(isDay('2028-02-29')).toBe(true)
    expect(isDay('')).toBe(false)
    expect(isClockTime('07:05')).toBe(true)
    expect(isClockTime('7:05')).toBe(false)
    expect(isClockTime('24:00')).toBe(false)
    expect(minutesOfDay('21:30')).toBe(1290)
    expect(minutesOfDay('nope')).toBeNull()
    expect(clockText(1290)).toBe('21:30')
  })
})
