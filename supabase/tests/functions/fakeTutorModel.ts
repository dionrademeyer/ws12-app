// A deterministic stand-in for a model provider, for tests only. It is never imported by an edge
// function. By default it answers with the first source's text and that source's id.
import type {
  TutorModel,
  TutorModelInput,
  TutorModelOutput,
} from '../../functions/_shared/tutorModel.ts'

export type FakeBehaviour =
  | 'echo_first_source'
  | 'no_answer'
  | 'invent_number'
  | 'invent_quote'
  | 'unknown_source'
  | 'fail'
  | 'hang'

export interface FakeTutorModel extends TutorModel {
  calls: TutorModelInput[]
}

export function createFakeTutorModel(
  behaviour: FakeBehaviour = 'echo_first_source',
): FakeTutorModel {
  const calls: TutorModelInput[] = []
  return {
    provider: 'test-fake',
    calls,
    async generate(input, signal): Promise<TutorModelOutput> {
      calls.push(input)
      const first = input.sources[0]
      const firstId = first ? [first.id] : []
      switch (behaviour) {
        case 'no_answer':
          return { text: null, sourceIds: [] }
        case 'invent_number':
          return { text: `${first?.text ?? ''} 87 percent of learners agree.`, sourceIds: firstId }
        case 'invent_quote':
          return { text: 'As the book says, "never give up on Tuesdays".', sourceIds: firstId }
        case 'unknown_source':
          return { text: first?.text ?? '', sourceIds: ['00000000-0000-4000-8000-000000000000'] }
        case 'fail':
          throw new Error('provider unavailable')
        case 'hang':
          return new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')))
          })
        default:
          return { text: first?.text ?? '', sourceIds: firstId }
      }
    },
  }
}
