import { matchRoutes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { nextWinRoutes } from '../domain/nextWin'
import { routes } from './routes'

describe('Your Next Win routes', () => {
  it.each(nextWinRoutes)('%s is a real screen in the app', (path) => {
    const matches = matchRoutes(routes, path) ?? []
    const screen = matches.at(-1)?.route
    expect(screen?.path).toBeDefined()
    expect(screen?.path).not.toBe('*')
    expect(screen?.index).not.toBe(true)
  })
})
