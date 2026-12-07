import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { App } from './App'

function startDemo() {
  window.sessionStorage.setItem('ws12.demo', 'on')
}

describe('Goals and Planner routes', () => {
  it('opens the Goals screen with the demo goals', async () => {
    startDemo()
    render(<App initialPath="/app/goals" />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Goals' })).toBeInTheDocument()
    expect(
      await screen.findByRole('article', { name: 'Improve Mathematics from 55% to 70%' }),
    ).toBeInTheDocument()
  })

  it('opens the Planner screen with its tabs', async () => {
    startDemo()
    render(<App initialPath="/app/planner" />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Planner' })).toBeInTheDocument()
    expect(await screen.findByRole('tablist', { name: 'Planner views' })).toBeInTheDocument()
  })

  it("opens the Planner from View all on the Dashboard's study plan", async () => {
    startDemo()
    const user = userEvent.setup()
    render(<App initialPath="/app/dashboard" />)
    await user.click(await screen.findByRole('link', { name: 'Open my planner' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Planner' })).toBeInTheDocument()
  })

  it('reaches both screens from the bottom navigation', async () => {
    startDemo()
    const user = userEvent.setup()
    render(<App initialPath="/app/dashboard" />)
    const [goals] = await screen.findAllByRole('link', { name: 'Goals' })
    await user.click(goals!)
    expect(await screen.findByRole('heading', { level: 1, name: 'Goals' })).toBeInTheDocument()
    await user.click(screen.getAllByRole('link', { name: 'Planner' })[0]!)
    expect(await screen.findByRole('heading', { level: 1, name: 'Planner' })).toBeInTheDocument()
  })
})
