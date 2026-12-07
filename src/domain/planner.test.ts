import { describe, expect, it } from 'vitest'
import {
  countedSessions,
  findOverlaps,
  isProposal,
  isPlannerActivityKey,
  monthGrid,
  nextSession,
  sessionErrorKeys,
  todaySessions,
  validateSessionDraft,
  weekView,
  type PlannerSession,
  type SessionDraft,
} from './planner'

// Week of Monday 10 May 2027. Times are South African (UTC+2).
const at = (local: string) => new Date(`${local}+02:00`)

function session(
  id: string,
  local: string,
  durationMinutes = 45,
  status: PlannerSession['status'] = 'planned',
): PlannerSession {
  return {
    id,
    subjectId: 'subject-math',
    activity: 'Exercise 4.2',
    startsAt: `${local}:00+02:00`,
    durationMinutes,
    notes: null,
    status,
    source: 'learner',
  }
}

const mondayEvening = session('s-mon-18', '2027-05-10T18:00')
const mondayAfternoon = session('s-mon-14', '2027-05-10T14:00', 60, 'completed')
// 00:30 on Tuesday in South Africa is still Monday in UTC.
const tuesdayEarly = session('s-tue-0030', '2027-05-11T00:30', 30)
const sundayLate = session('s-sun-21', '2027-05-16T21:00')
const nextMonday = session('s-next-mon', '2027-05-17T08:00', 60, 'skipped')
// A starter plan session waiting for the learner.
const mondayProposal = {
  ...session('s-mon-16-proposal', '2027-05-10T16:00', 45, 'proposed'),
  source: 'template' as const,
}
const all = [mondayEvening, sundayLate, tuesdayEarly, mondayAfternoon, nextMonday]

describe('todaySessions', () => {
  it('returns the day in South African time, earliest first', () => {
    expect(todaySessions(all, at('2027-05-10T07:00:00')).map((entry) => entry.id)).toEqual([
      's-mon-14',
      's-mon-18',
    ])
    expect(todaySessions(all, at('2027-05-11T00:10:00')).map((entry) => entry.id)).toEqual([
      's-tue-0030',
    ])
  })

  it('is empty on a day with nothing planned', () => {
    expect(todaySessions(all, at('2027-05-12T09:00:00'))).toEqual([])
  })
})

describe('weekView', () => {
  it('lays out Monday to Sunday with empty days kept', () => {
    const week = weekView(all, '2027-05-13')
    expect(week.weekStart).toBe('2027-05-10')
    expect(week.days.map((entry) => entry.day)).toEqual([
      '2027-05-10',
      '2027-05-11',
      '2027-05-12',
      '2027-05-13',
      '2027-05-14',
      '2027-05-15',
      '2027-05-16',
    ])
    expect(week.days.map((entry) => entry.sessions.length)).toEqual([2, 1, 0, 0, 0, 0, 1])
    expect(week.days[6]?.weekday).toBe(7)
  })

  it('leaves out sessions from other weeks', () => {
    const week = weekView(all, '2027-05-17')
    expect(week.days[0]?.sessions.map((entry) => entry.id)).toEqual(['s-next-mon'])
  })
})

describe('monthGrid', () => {
  it('builds whole Monday-first weeks with counts and completion', () => {
    const grid = monthGrid(all, '2027-05', '2027-05-10')
    // May 2027 starts on a Saturday and ends on a Monday: 26 April to 6 June.
    expect(grid.weeks).toHaveLength(6)
    expect(grid.weeks.every((week) => week.length === 7)).toBe(true)
    expect(grid.weeks[0]?.[0]?.day).toBe('2027-04-26')
    expect(grid.weeks[0]?.[0]?.inMonth).toBe(false)
    expect(grid.weeks[5]?.[6]?.day).toBe('2027-06-06')

    const cells = grid.weeks.flat()
    const monday = cells.find((cell) => cell.day === '2027-05-10')
    expect(monday).toMatchObject({ total: 2, completed: 1, allDone: false, isToday: true })
    const skippedDay = cells.find((cell) => cell.day === '2027-05-17')
    expect(skippedDay).toMatchObject({ total: 0, skipped: 1, allDone: false })
  })

  it('marks a day done when every counted session is completed', () => {
    const grid = monthGrid([mondayAfternoon], '2027-05', '2027-05-20')
    const monday = grid.weeks.flat().find((cell) => cell.day === '2027-05-10')
    expect(monday).toMatchObject({ total: 1, completed: 1, allDone: true, isToday: false })
  })

  it('counts proposals on their own, never in the total', () => {
    const grid = monthGrid([...all, mondayProposal], '2027-05', '2027-05-10')
    const monday = grid.weeks.flat().find((cell) => cell.day === '2027-05-10')
    expect(monday).toMatchObject({ total: 2, completed: 1, proposed: 1, allDone: false })
  })

  it('handles February in a leap year and refuses a bad month', () => {
    const grid = monthGrid([], '2028-02', '2028-02-01')
    const inMonth = grid.weeks.flat().filter((cell) => cell.inMonth)
    expect(inMonth).toHaveLength(29)
    expect(() => monthGrid([], '2028-13', '2028-02-01')).toThrow(RangeError)
  })
})

describe('nextSession', () => {
  it('picks the earliest planned session that has not ended', () => {
    expect(nextSession(all, at('2027-05-10T12:00:00'))).toEqual({
      session: mondayEvening,
      state: 'upcoming',
    })
  })

  it('offers a session that is in progress', () => {
    expect(nextSession(all, at('2027-05-10T18:20:00'))).toEqual({
      session: mondayEvening,
      state: 'in_progress',
    })
  })

  it('never offers a proposal the learner has not accepted', () => {
    expect(nextSession([mondayProposal], at('2027-05-10T12:00:00'))).toBeNull()
    expect(nextSession([mondayProposal, ...all], at('2027-05-10T12:00:00'))?.session.id).toBe(
      's-mon-18',
    )
  })

  it('skips completed and skipped sessions and ended ones', () => {
    expect(nextSession(all, at('2027-05-10T18:45:00'))?.session.id).toBe('s-tue-0030')
    expect(nextSession(all, at('2027-05-16T22:00:00'))).toBeNull()
  })
})

describe('findOverlaps', () => {
  it('finds sessions that share time and ignores ones that only touch', () => {
    const draft = { startsAt: '2027-05-10T18:30:00+02:00', durationMinutes: 30 }
    expect(findOverlaps(draft, all).map((entry) => entry.id)).toEqual(['s-mon-18'])
    const touching = { startsAt: '2027-05-10T18:45:00+02:00', durationMinutes: 30 }
    expect(findOverlaps(touching, all)).toEqual([])
  })

  it('ignores the session being edited and skipped sessions', () => {
    expect(findOverlaps({ ...mondayEvening, durationMinutes: 90 }, all)).toEqual([])
    const overSkipped = { startsAt: '2027-05-17T08:30:00+02:00', durationMinutes: 30 }
    expect(findOverlaps(overSkipped, all)).toEqual([])
  })
})

describe('proposals', () => {
  it('do not block time, so a new session over one gets no overlap warning', () => {
    const draft = { startsAt: '2027-05-10T16:15:00+02:00', durationMinutes: 30 }
    expect(findOverlaps(draft, [mondayProposal])).toEqual([])
  })

  it('are told apart from counted sessions', () => {
    expect(isProposal(mondayProposal)).toBe(true)
    expect(isProposal(mondayEvening)).toBe(false)
    expect(countedSessions([...all, mondayProposal]).map((entry) => entry.id)).toEqual([
      's-mon-18',
      's-sun-21',
      's-tue-0030',
      's-mon-14',
    ])
  })
})

describe('validateSessionDraft', () => {
  const draft: SessionDraft = {
    subjectId: 'subject-math',
    activity: 'Trigonometry exercise',
    day: '2027-05-12',
    startTime: '16:00',
    durationMinutes: 45,
    notes: '',
  }

  it('accepts a complete draft and gives the start in South African time', () => {
    expect(validateSessionDraft(draft, all)).toEqual({
      valid: true,
      errors: [],
      startsAt: '2027-05-12T16:00:00+02:00',
      overlaps: [],
    })
  })

  it('reports each problem as an i18n key', () => {
    const check = validateSessionDraft({
      ...draft,
      activity: '   ',
      startTime: '',
      durationMinutes: 4,
      notes: 'x'.repeat(2001),
    })
    expect(check.valid).toBe(false)
    expect(check.errors).toEqual([
      { field: 'activity', key: 'planner.error.activityRequired' },
      { field: 'startTime', key: 'planner.error.startTimeRequired' },
      { field: 'durationMinutes', key: 'planner.error.durationOutOfRange' },
      { field: 'notes', key: 'planner.error.notesTooLong' },
    ])
    expect(check.startsAt).toBeNull()
    for (const error of check.errors) expect(sessionErrorKeys).toContain(error.key)
  })

  it('checks the duration range 5 to 600 minutes', () => {
    const minutes = (durationMinutes: number | null) =>
      validateSessionDraft({ ...draft, durationMinutes }).valid
    expect(minutes(5)).toBe(true)
    expect(minutes(600)).toBe(true)
    expect(minutes(601)).toBe(false)
    expect(minutes(30.5)).toBe(false)
    expect(minutes(null)).toBe(false)
  })

  it('refuses a bad time, a missing day and a very long activity', () => {
    const check = validateSessionDraft({
      ...draft,
      activity: 'a'.repeat(201),
      day: '',
      startTime: '25:00',
    })
    expect(check.errors.map((error) => error.key)).toEqual([
      'planner.error.activityTooLong',
      'planner.error.dayRequired',
      'planner.error.startTimeInvalid',
    ])
  })

  it('warns about overlaps without blocking the save', () => {
    const check = validateSessionDraft({ ...draft, day: '2027-05-10', startTime: '18:15' }, all)
    expect(check.valid).toBe(true)
    expect(check.overlaps.map((entry) => entry.id)).toEqual(['s-mon-18'])
    const editing = validateSessionDraft(
      { ...draft, id: 's-mon-18', day: '2027-05-10', startTime: '18:15' },
      all,
    )
    expect(editing.overlaps).toEqual([])
  })
})

describe('isPlannerActivityKey', () => {
  it('tells suggested activities from text the learner typed', () => {
    expect(isPlannerActivityKey('planner.activity.pastPaper')).toBe(true)
    expect(isPlannerActivityKey('Exercise 4.2')).toBe(false)
  })
})
