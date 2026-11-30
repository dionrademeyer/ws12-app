import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppNotification } from '../../data/dashboard'
import { AppError } from '../../data/errors'
import { mockRepository, renderWithBackend } from '../../test/fakeBackend'
import { summary } from '../dashboard/testData'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T08:00:00Z'))
})
afterEach(() => vi.useRealTimers())

const notifications: AppNotification[] = [
  {
    id: 'note-1',
    type: 'study_reminder',
    titleKey: 'notification.studyReminder',
    params: {},
    link: '/app/dashboard',
    readAt: null,
    createdAt: '2026-11-30T04:30:00Z',
  },
  {
    id: 'note-2',
    type: 'exam_countdown',
    titleKey: 'notification.trialCountdown',
    params: { days: 30 },
    link: null,
    readAt: null,
    createdAt: '2026-11-30T04:00:00Z',
  },
  {
    id: 'note-3',
    type: 'achievement',
    titleKey: 'notification.streakMilestone',
    params: { days: 3 },
    link: null,
    readAt: '2026-11-28T17:00:00Z',
    createdAt: '2026-11-28T16:10:00Z',
  },
]

function bell() {
  return screen.getByRole('link', { name: /^Notifications/ })
}

describe('notification bell', () => {
  it.each([
    [3, '3'],
    [12, '9+'],
  ])('shows %i unread as "%s" and says the real number', async (count, badge) => {
    const { repository } = renderWithBackend('/app/profile', {
      repository: mockRepository({ getUnreadNotificationCount: async () => count }),
    })
    const link = await screen.findByRole('link', { name: `Notifications, ${count} unread` })
    expect(link).toHaveTextContent(badge)
    expect(link).toHaveAttribute('href', '/app/notifications')
    expect(repository.getUnreadNotificationCount).toHaveBeenCalled()
  })

  it('shows no badge when everything is read', async () => {
    renderWithBackend('/app/profile', {
      repository: mockRepository({ getUnreadNotificationCount: async () => 0 }),
    })
    const link = await screen.findByRole('link', { name: 'Notifications, 0 unread' })
    expect(link).toHaveTextContent('')
  })

  it('uses the count from the dashboard summary on the Dashboard', async () => {
    const { repository } = renderWithBackend('/app/dashboard', {
      repository: mockRepository({
        getDashboardSummary: async () => summary({ unreadNotifications: 4 }),
      }),
    })
    expect(await screen.findByRole('link', { name: 'Notifications, 4 unread' })).toBeVisible()
    expect(repository.getUnreadNotificationCount).not.toHaveBeenCalled()
  })

  it('has a plain name until the count arrives', async () => {
    renderWithBackend('/app/profile', {
      repository: mockRepository({
        getUnreadNotificationCount: () => new Promise(() => undefined),
      }),
    })
    await screen.findByText('Thabo Mokoena')
    expect(bell()).toHaveAccessibleName('Notifications')
  })
})

describe('notifications centre', () => {
  function setup(overrides: Parameters<typeof mockRepository>[0] = {}) {
    const repository = mockRepository({
      listNotifications: async () => structuredClone(notifications),
      getUnreadNotificationCount: async () => 2,
      markNotificationRead: async () => undefined,
      markAllNotificationsRead: async () => 2,
      ...overrides,
    })
    return { user: userEvent.setup(), ...renderWithBackend('/app/notifications', { repository }) }
  }

  it('groups by Today and Earlier with translated titles and times', async () => {
    setup()
    const todayGroup = (await screen.findByRole('heading', { name: 'Today' })).closest('section')!
    expect(
      within(todayGroup).getByRole('link', {
        name: "Time for today's study. Your plan is ready.",
      }),
    ).toHaveAttribute('href', '/app/dashboard')
    expect(within(todayGroup).getByText('Your trial exams start in 30 days.')).toBeInTheDocument()
    expect(within(todayGroup).getByText('06:30')).toBeInTheDocument()
    const earlier = screen.getByRole('heading', { name: 'Earlier' }).closest('section')!
    expect(within(earlier).getByText('You reached a 3-day streak.')).toBeInTheDocument()
    expect(within(earlier).getByText('28 November 2026')).toBeInTheDocument()
    expect(within(earlier).queryByRole('button', { name: /Mark as read/ })).toBeNull()
  })

  it('marks one notification read and updates the bell', async () => {
    const { user, repository } = setup()
    await screen.findByRole('link', { name: 'Notifications, 2 unread' })
    await user.click(
      screen.getByRole('button', { name: 'Mark as read: Your trial exams start in 30 days.' }),
    )
    expect(repository.markNotificationRead).toHaveBeenCalledWith('note-2')
    expect(bell()).toHaveAccessibleName('Notifications, 1 unread')
    expect(
      screen.queryByRole('button', { name: 'Mark as read: Your trial exams start in 30 days.' }),
    ).toBeNull()
  })

  it('marks a notification read when it is opened', async () => {
    const { user, repository } = setup({
      getDashboardSummary: async () => summary({ unreadNotifications: 1 }),
    })
    await user.click(
      await screen.findByRole('link', { name: "Time for today's study. Your plan is ready." }),
    )
    expect(repository.markNotificationRead).toHaveBeenCalledWith('note-1')
    expect(await screen.findByRole('heading', { name: 'Hi Thabo' })).toBeInTheDocument()
  })

  it('marks all as read', async () => {
    const { user, repository } = setup()
    await user.click(await screen.findByRole('button', { name: 'Mark all as read' }))
    expect(repository.markAllNotificationsRead).toHaveBeenCalled()
    expect(await screen.findByText('All notifications are marked as read.')).toBeInTheDocument()
    expect(bell()).toHaveAccessibleName('Notifications, 0 unread')
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull()
  })

  it('puts the unread state back when marking read fails', async () => {
    const { user } = setup({
      markNotificationRead: async () => {
        throw new AppError('network')
      },
    })
    const button = await screen.findByRole('button', {
      name: 'Mark as read: Your trial exams start in 30 days.',
    })
    await user.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't update that.")
    await waitFor(() => expect(bell()).toHaveAccessibleName('Notifications, 2 unread'))
    expect(
      screen.getByRole('button', { name: 'Mark as read: Your trial exams start in 30 days.' }),
    ).toBeInTheDocument()
  })

  it('shows a general title for an unknown key and never follows an outside link', async () => {
    setup({
      listNotifications: async () => [
        {
          ...notifications[0]!,
          titleKey: 'something.else',
          link: 'https://example.com',
        },
      ],
    })
    expect(await screen.findByText('You have a new notification.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'You have a new notification.' })).toBeNull()
  })

  it('says all caught up when there are none', async () => {
    setup({ listNotifications: async () => [] })
    expect(await screen.findByText("You're all caught up.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to my dashboard' })).toHaveAttribute(
      'href',
      '/app/dashboard',
    )
  })

  it('shows a retry when the list fails to load', async () => {
    let fail = true
    const { user } = setup({
      listNotifications: async () => {
        if (fail) throw new AppError('network')
        return structuredClone(notifications)
      },
    })
    expect(await screen.findByText("We couldn't load your notifications.")).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument()
  })
})
