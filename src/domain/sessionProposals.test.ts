import { describe, expect, it } from 'vitest'
import type { PlannerSession } from './planner'
import { dropOverlappingProposals, isValidProposal, type SessionProposal } from './sessionProposals'

function proposal(
  key: string,
  local: string,
  durationMinutes = 45,
  changes: Partial<SessionProposal> = {},
): SessionProposal {
  return {
    key,
    source: 'ai',
    subjectId: 'subject-phsc',
    activity: 'planner.activity.practice',
    startsAt: `${local}:00+02:00`,
    durationMinutes,
    ...changes,
  }
}

function session(id: string, local: string, status: PlannerSession['status']): PlannerSession {
  return {
    id,
    subjectId: 'subject-math',
    activity: 'Exercise 4.2',
    startsAt: `${local}:00+02:00`,
    durationMinutes: 60,
    notes: null,
    status,
    source: 'learner',
  }
}

const sessions = [
  session('planned-18', '2027-05-10T18:00', 'planned'),
  session('done-14', '2027-05-10T14:00', 'completed'),
  session('skipped-20', '2027-05-10T20:00', 'skipped'),
  session('proposed-08', '2027-05-10T08:00', 'proposed'),
]

describe('dropOverlappingProposals', () => {
  it('drops proposals that clash with planned or completed sessions', () => {
    const kept = dropOverlappingProposals(
      [
        proposal('clash-planned', '2027-05-10T18:30'),
        proposal('clash-done', '2027-05-10T13:30'),
        proposal('after-planned', '2027-05-10T19:00'),
        proposal('over-skipped', '2027-05-10T20:00'),
        proposal('over-saved-proposal', '2027-05-10T08:30'),
      ],
      sessions,
    )
    expect(kept.map((entry) => entry.key)).toEqual([
      'after-planned',
      'over-skipped',
      'over-saved-proposal',
    ])
  })

  it('keeps the first of two proposals that clash with each other', () => {
    const kept = dropOverlappingProposals(
      [proposal('first', '2027-05-11T16:00'), proposal('second', '2027-05-11T16:30')],
      [],
    )
    expect(kept.map((entry) => entry.key)).toEqual(['first'])
  })

  it('drops proposals that are not valid, such as free text from a model', () => {
    const freeText = proposal('free-text', '2027-05-12T16:00', 45, {
      activity: 'Read about Newton' as SessionProposal['activity'],
    })
    const tooLong = proposal('too-long', '2027-05-12T08:00', 601)
    const badTime = proposal('bad-time', '2027-05-12T08:00', 45, { startsAt: 'tomorrow' })
    expect(isValidProposal(freeText)).toBe(false)
    expect(dropOverlappingProposals([freeText, tooLong, badTime], [])).toEqual([])
  })
})
