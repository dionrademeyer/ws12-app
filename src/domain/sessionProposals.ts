// Sessions the app suggests but the learner has not accepted yet: the starter plan today
// (source 'template') and the Study Planner Agent later (source 'ai', Product Bible 7.5).
// Proposals are saved as study_sessions rows with status 'proposed' (create_starter_plan, or the
// agent on the server) and only become 'planned' when the learner accepts them, one by one or
// all at once. Rejecting one deletes it. Until then they never count and never block time.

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
// Saved proposals in `sessions` are ignored, since a new plan replaces them.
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
