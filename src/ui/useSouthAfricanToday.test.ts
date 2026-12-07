import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSouthAfricanToday } from './useSouthAfricanToday'

afterEach(() => {
  vi.useRealTimers()
})

describe('useSouthAfricanToday', () => {
  it('moves on to the next day at South African midnight', () => {
    // 23:59:30 on Monday 7 December 2026 in South Africa.
    vi.useFakeTimers({ now: new Date('2026-12-07T21:59:30Z') })
    const { result } = renderHook(() => useSouthAfricanToday())
    expect(result.current).toBe('2026-12-07')
    act(() => vi.advanceTimersByTime(29_000))
    expect(result.current).toBe('2026-12-07')
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current).toBe('2026-12-08')
    // And again the night after.
    act(() => vi.advanceTimersByTime(24 * 60 * 60 * 1000))
    expect(result.current).toBe('2026-12-09')
  })

  it('checks the day again when the tab becomes visible', () => {
    vi.useFakeTimers({ now: new Date('2026-12-07T10:00:00Z'), toFake: ['Date'] })
    const { result } = renderHook(() => useSouthAfricanToday())
    vi.setSystemTime(new Date('2026-12-08T06:00:00Z'))
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current).toBe('2026-12-08')
  })
})
