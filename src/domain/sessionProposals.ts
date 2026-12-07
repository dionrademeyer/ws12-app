// Sessions the app suggests but the learner has not accepted yet: the starter plan today
// (source 'template') and the Study Planner Agent later (source 'ai', Product Bible 7.5).
// A proposal is never saved on its own. Only the learner accepts it, one by one or all at once,
// and only then does it become a study_sessions row with the same source.

import {
  isPlannerActivityKey,
  occupiesTime,
  sessionLimits,
  spansOverlap,
  type PlannerActivityKey,
  type PlannerSession,
} from './planner'

export type ProposalSource = 'template' | 'ai'

export interface SessionProposal {
  // Stable for the same proposal, so the list can track accepted and rejected items.
  key: string
  source: ProposalSource
  subjectId: string | null
  // Always a generic activity key, never free text, so no lesson content can be invented.
  activity: PlannerActivityKey
  // ISO timestamp with the +02:00 offset.
  startsAt: string
  durationMinutes: number
}

export function isValidProposal(proposal: SessionProposal): boolean {
  return (
    (proposal.source === 'template' || proposal.source === 'ai') &&
    isPlannerActivityKey(proposal.activity) &&
    !Number.isNaN(Date.parse(proposal.startsAt)) &&
    Number.isInteger(proposal.durationMinutes) &&
    proposal.durationMinutes >= sessionLimits.minMinutes &&
    proposal.durationMinutes <= sessionLimits.maxMinutes
  )
}

// Keeps the proposals that fit around the learner's sessions. A proposal is dropped when it is
// not valid, overlaps a planned or completed session, or overlaps a proposal kept before it.
export function dropOverlappingProposals(
  proposals: readonly SessionProposal[],
  sessions: readonly PlannerSession[],
): SessionProposal[] {
  const taken = sessions.filter(occupiesTime)
  const kept: SessionProposal[] = []
  for (const proposal of proposals) {
    if (!isValidProposal(proposal)) continue
    if (taken.some((session) => spansOverlap(proposal, session))) continue
    if (kept.some((other) => spansOverlap(proposal, other))) continue
    kept.push(proposal)
  }
  return kept
}
