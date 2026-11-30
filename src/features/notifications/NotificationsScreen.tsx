import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../../auth/useSession'
import type { AppNotification } from '../../data/dashboard'
import { errorCodeOf } from '../../data/errors'
import { useRepositoryQuery } from '../../data/useRepositoryQuery'
import { localClock } from '../../domain/nextWin'
import { errorMessageKey } from '../../i18n/errorMessages'
import { isMessageKey } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'
import { Button } from '../../ui/Button'
import { buttonClass } from '../../ui/buttonClass'
import { Card } from '../../ui/Card'
import { formatDate, formatTime } from '../../ui/formatDate'
import { LoadError, LoadingCard } from '../../ui/LoadStates'
import { Notice } from '../../ui/Notice'
import { PageTitle } from '../../ui/PageTitle'
import { useUnreadCount } from './unreadCount'

// Only paths inside the app are followed.
function safeLink(link: string | null): string | null {
  return link && /^\/app\/[\w/-]*$/.test(link) ? link : null
}

export function NotificationsScreen() {
  const { t, language } = useI18n()
  const { repository } = useSession()
  const { setCount } = useUnreadCount()
  const query = useRepositoryQuery((source) => source.listNotifications())
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [markingAll, setMarkingAll] = useState(false)

  if (query.state.status === 'loading') return <LoadingCard />
  if (query.state.status === 'error') {
    return <LoadError message={t('notifications.loadError')} onRetry={query.retry} />
  }

  const list = query.state.data
  const unread = list.filter((entry) => !entry.readAt).length
  const today = localClock(new Date()).today
  const groups = [
    {
      key: 'today',
      title: t('notifications.today'),
      items: list.filter((entry) => localClock(new Date(entry.createdAt)).today === today),
    },
    {
      key: 'earlier',
      title: t('notifications.earlier'),
      items: list.filter((entry) => localClock(new Date(entry.createdAt)).today !== today),
    },
  ].filter((group) => group.items.length > 0)

  function title(entry: AppNotification): string {
    return isMessageKey(entry.titleKey) && entry.titleKey.startsWith('notification.')
      ? t(entry.titleKey, entry.params)
      : t('notifications.fallback')
  }

  function apply(next: AppNotification[]) {
    query.setData(next)
    setCount(next.filter((entry) => !entry.readAt).length)
  }

  function fail(error: unknown) {
    setStatus({
      tone: 'error',
      text: t('notifications.actionFailed', { reason: t(errorMessageKey(errorCodeOf(error))) }),
    })
  }

  async function markRead(entry: AppNotification) {
    if (!repository || entry.readAt) return
    setStatus(null)
    const readAt = new Date().toISOString()
    apply(list.map((item) => (item.id === entry.id ? { ...item, readAt } : item)))
    try {
      await repository.markNotificationRead(entry.id)
    } catch (error) {
      apply(list)
      fail(error)
    }
  }

  async function markAll() {
    if (!repository) return
    setStatus(null)
    setMarkingAll(true)
    try {
      await repository.markAllNotificationsRead()
      const readAt = new Date().toISOString()
      apply(list.map((item) => (item.readAt ? item : { ...item, readAt })))
      setStatus({ tone: 'success', text: t('notifications.allRead') })
    } catch (error) {
      fail(error)
    } finally {
      setMarkingAll(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{t('notifications.title')}</PageTitle>
        {unread > 0 && (
          <Button variant="secondary" busy={markingAll} onClick={markAll}>
            {t('notifications.markAll')}
          </Button>
        )}
      </div>
      {status && <Notice tone={status.tone}>{status.text}</Notice>}

      {list.length === 0 && (
        <Card className="flex flex-col items-start gap-3">
          <p className="text-lg font-semibold">{t('notifications.empty')}</p>
          <Link to="/app/dashboard" className={buttonClass('primary')}>
            {t('notifications.backToDashboard')}
          </Link>
        </Card>
      )}

      {groups.map((group) => (
        <section key={group.key} aria-labelledby={`notifications-${group.key}`}>
          <h2 id={`notifications-${group.key}`} className="mb-2 text-lg font-bold">
            {group.title}
          </h2>
          <ul className="flex flex-col gap-2">
            {group.items.map((entry) => {
              const text = title(entry)
              const link = safeLink(entry.link)
              const isUnread = !entry.readAt
              const when =
                group.key === 'today'
                  ? formatTime(entry.createdAt, language)
                  : formatDate(entry.createdAt, language)
              return (
                <li
                  key={entry.id}
                  className={`flex items-start gap-3 rounded-2xl p-4 shadow-sm ring-1 ring-navy/5 ${
                    isUnread ? 'bg-white' : 'bg-white/60'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${
                      isUnread ? 'bg-indigo' : 'bg-transparent'
                    }`}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    {isUnread && <span className="sr-only">{t('notifications.unread')}</span>}
                    {link ? (
                      <Link
                        to={link}
                        onClick={() => markRead(entry)}
                        className={`inline-flex min-h-11 items-center break-words text-indigo underline-offset-4 hover:underline ${
                          isUnread ? 'font-bold' : 'font-medium'
                        }`}
                      >
                        {text}
                      </Link>
                    ) : (
                      <p
                        className={`flex min-h-11 items-center break-words ${isUnread ? 'font-bold' : ''}`}
                      >
                        {text}
                      </p>
                    )}
                    <p className="text-sm text-navy/75">{when}</p>
                  </div>
                  {isUnread && (
                    <button
                      type="button"
                      onClick={() => markRead(entry)}
                      aria-label={t('notifications.markReadItem', { title: text })}
                      className="min-h-11 shrink-0 rounded-full px-3 text-sm font-semibold text-indigo hover:bg-indigo/5"
                    >
                      {t('notifications.markRead')}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
