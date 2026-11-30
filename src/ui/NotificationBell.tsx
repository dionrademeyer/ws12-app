import { Link } from 'react-router-dom'
import { useI18n } from '../i18n/useI18n'
import { Icon } from './Icon'

// The accessible name always carries the real number; the badge shows at most 9+.
export function NotificationBell({ count, to }: { count: number | null; to: string }) {
  const { t } = useI18n()
  const label = count === null ? t('a11y.notificationsPlain') : t('a11y.notifications', { count })
  return (
    <Link
      to={to}
      aria-label={label}
      className="relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"
    >
      <Icon name="bell" />
      {count !== null && count > 0 && (
        <span
          aria-hidden="true"
          className="absolute top-0.5 right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1 text-xs leading-none font-bold text-navy ring-2 ring-navy"
        >
          {count > 9 ? t('notifications.badgeMany') : count}
        </span>
      )}
    </Link>
  )
}
