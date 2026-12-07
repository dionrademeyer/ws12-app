import { describe, expect, it } from 'vitest'
import { goalErrorKeys, goalTypes } from '../domain/goals'
import { plannerActivityKeys, sessionErrorKeys } from '../domain/planner'
import { starterPlanEmptyKeys } from '../domain/starterPlan'
import af from './af.json'
import en from './en.json'

const keys = [
  ...plannerActivityKeys,
  ...sessionErrorKeys,
  ...goalErrorKeys,
  ...Object.values(starterPlanEmptyKeys),
  ...goalTypes.map((type) => `goals.type.${type}`),
  'goals.warning.lowerTarget',
]

describe('Goals and Planner keys', () => {
  it.each(keys)('%s is in English and Afrikaans', (key) => {
    expect(en).toHaveProperty([key])
    expect(af).toHaveProperty([key])
  })

  it('uses the agreed English for the suggested activities and the lower target warning', () => {
    expect(plannerActivityKeys.map((key) => en[key])).toEqual([
      'Revise',
      'Practice questions',
      'Summarise your notes',
      'Past paper',
    ])
    expect(en['goals.warning.lowerTarget']).toBe(
      'Your target is lower than where you are now. Is that right?',
    )
  })
})
