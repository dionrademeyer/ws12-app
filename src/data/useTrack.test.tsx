import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext, type SessionValue } from '../auth/context'
import { mockRepository } from '../test/fakeBackend'
import type { LearnerRepository } from './learner'
import { resetTrackedOnce, useTrack, useTrackOnce } from './useTrack'

beforeEach(() => resetTrackedOnce())

function withRepository(repository: LearnerRepository, ui: React.ReactNode) {
  const value = { repository } as unknown as SessionValue
  return render(<SessionContext.Provider value={value}>{ui}</SessionContext.Provider>)
}

function Tracker({ fire }: { fire: (track: ReturnType<typeof useTrack>) => void }) {
  fire(useTrack())
  return null
}

function ShownOnce({ id }: { id: string }) {
  useTrackOnce({ name: 'tip_viewed', props: { tip_id: id } }, `tip:${id}`)
  return null
}

describe('analytics hooks', () => {
  it('never lets a failed event reach the learner', async () => {
    const repository = mockRepository({
      trackEvent: async () => {
        throw new Error('consent_required')
      },
    })
    withRepository(repository, <Tracker fire={(track) => track({ name: 'ai_tutor_opened' })} />)
    await vi.waitFor(() => expect(repository.trackEvent).toHaveBeenCalled())
  })

  it('records nothing in the demo', () => {
    const repository = { ...mockRepository(), isDemo: true }
    withRepository(repository, <Tracker fire={(track) => track({ name: 'ai_tutor_opened' })} />)
    expect(repository.trackEvent).not.toHaveBeenCalled()
  })

  it('records a shown item once per visit', () => {
    const repository = mockRepository()
    const { rerender } = withRepository(repository, <ShownOnce id="a" />)
    rerender(
      <SessionContext.Provider value={{ repository } as unknown as SessionValue}>
        <ShownOnce id="a" />
      </SessionContext.Provider>,
    )
    withRepository(repository, <ShownOnce id="a" />)
    withRepository(repository, <ShownOnce id="b" />)
    expect(repository.trackEvent).toHaveBeenCalledTimes(2)
  })
})
