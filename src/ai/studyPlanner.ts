import type { Language } from '../domain/language'
import type { PlannerSession } from '../domain/planner'
import type { SessionProposal } from '../domain/sessionProposals'

// Contract for the future Study Planner Agent (Product Bible 7.2 and 7.5). Not built yet: the
// agent will run in the ai-gateway edge function with the propose_study_sessions tool only.
// It proposes and never plans: with the service role it writes study_sessions rows with source
// 'ai', which the server always saves with status 'proposed' (docs/api-contract.md). They become
// 'planned' only when the learner accepts them, and rejecting one deletes it. Before writing,
// the proposals go through dropOverlappingProposals so nothing clashes with sessions the
// learner already has.

export interface StudyPlannerAgentInput {
  language: Language
  // South African calendar day of the Monday the proposals are for.
  weekStart: string
  // Subject ids only. No names or other personal details go to the agent.
  subjectIds: string[]
  existingSessions: Pick<PlannerSession, 'startsAt' | 'durationMinutes' | 'status'>[]
}

export interface StudyPlannerAgentOutput {
  proposals: (SessionProposal & { source: 'ai' })[]
}
