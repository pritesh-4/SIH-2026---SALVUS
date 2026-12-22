import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, X } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useNotifications } from '../../hooks/useNotifications'
import { usePopover } from '../../hooks/usePopover'
import { formatRelativeFreshness } from '../../lib/freshness'
import { cn } from '../../lib/utils'
import {
  isBrowserNotificationEnabled,
  isNotificationSupported,
  requestNotificationPermission,
  setBrowserNotificationEnabled,
} from '../../services/browserNotificationService'
import { SimulatedBadge } from '../common/SimulatedBadge'
import { Badge, Button, EmptyState, LoadingState, Toggle } from '../ui'

const PRIORITY_BADGES = {
  CRITICAL: { label: 'Critical', variant: 'critical' },
  URGENT: { label: 'Urgent', variant: 'warning' },
}

const VIEWS = [
  { id: 'unread', label: 'Unread' },
  { id: 'all', label: 'All' },
  { id: 'sms', label: 'Text messages' },
]

const age = (timestamp) => formatRelativeFreshness(timestamp, '').trim()

const NotificationRow = ({ item, onOpen }) => {
  const badge = PRIORITY_BADGES[item.priority]
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="block w-full cursor-pointer px-4 py-3 text-left hover:bg-salvus-surface-hover"
      >
        <span className="flex items-baseline justify-between gap-3 text-sm">
          <span
            className={cn(
              'min-w-0 text-salvus-text-primary',
              item.read_at ? 'font-medium' : 'font-semibold'
            )}
          >
            {!item.read_at && <span className="sr-only">Unread: </span>}
            {item.title}
          </span>
          <span className="shrink-0 text-xs text-salvus-text-muted">{age(item.created_at)}</span>
        </span>
        <span className="mt-0.5 block text-sm text-salvus-text-secondary">{item.message}</span>
        {badge && !item.read_at && (
          <Badge variant={badge.variant} size="sm" className="mt-2">
            {badge.label}
          </Badge>
        )}
      </button>
    </li>
  )
}

const SmsRow = ({ delivery }) => (
  <li className="px-4 py-3 text-sm">
    <span className="flex items-baseline justify-between gap-3">
      <span className="font-medium tabular-nums">{delivery.recipient_phone}</span>
      <span className="shrink-0 text-xs text-salvus-text-muted">{age(delivery.created_at)}</span>
    </span>
    <span className="mt-1 flex items-center gap-2 text-salvus-text-secondary">
      {delivery.status?.toLowerCase()}
      {delivery.is_demo && <SimulatedBadge />}
    </span>
    {delivery.error_message && (
      <span className="mt-1 block text-salvus-critical-text">{delivery.error_message}</span>
    )}
  </li>
)

/** The bell: what changed, newest first. Choosing an entry opens its incident. */
export const NotificationCenter = () => {
  const {
    notifications,
    unreadCount,
    deliveries,
    isLoading,
    markAsRead,
    markAllAsRead,
    refreshDeliveries,
  } = useNotifications()
  const { role } = useAuth()
  const navigate = useNavigate()
  const { isOpen, close, toggle, rootRef, triggerRef } = usePopover()
  const [view, setView] = useState('unread')
  const [hasBrowserAlerts, setHasBrowserAlerts] = useState(isBrowserNotificationEnabled)

  useEffect(() => {
    if (isOpen) refreshDeliveries()
  }, [isOpen, refreshDeliveries])

  const openNotification = (item) => {
    if (!item.read_at) markAsRead(item.id)
    if (!item.incident_id) return
    close()
    navigate(
      role === 'CITIZEN'
        ? `/citizen/emergency?incidentId=${item.incident_id}`
        : `/authority?incident=${item.incident_id}`
    )
  }

  const toggleBrowserAlerts = async (isWanted) => {
    if (!isWanted) {
      setBrowserNotificationEnabled(false)
      setHasBrowserAlerts(false)
      return
    }
    setHasBrowserAlerts((await requestNotificationPermission()) === 'granted')
  }

  const shown = view === 'unread' ? notifications.filter((n) => !n.read_at) : notifications

  let content
  if (view === 'sms') {
    content = deliveries.length ? (
      <ul className="divide-y divide-salvus-border">
        {deliveries.map((delivery) => (
          <SmsRow key={delivery.id} delivery={delivery} />
        ))}
      </ul>
    ) : (
      <EmptyState
        title="No text messages yet"
        description="When someone sends an SOS, messages to their emergency contacts show here."
      />
    )
  } else if (isLoading && !notifications.length) {
    content = <LoadingState variant="skeleton" lines={5} className="p-4" />
  } else if (!shown.length) {
    content = (
      <EmptyState
        title={view === 'unread' ? 'Nothing unread' : 'No notifications yet'}
        description="New reports and changes to an incident show here."
      />
    )
  } else {
    content = (
      <ul className="divide-y divide-salvus-border">
        {shown.map((item) => (
          <NotificationRow key={item.id} item={item} onOpen={openNotification} />
        ))}
      </ul>
    )
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-expanded={isOpen}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        className="relative grid h-11 w-11 cursor-pointer place-items-center rounded-lg text-salvus-text-secondary hover:bg-salvus-surface-hover hover:text-salvus-text-primary"
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-salvus-accent px-1 text-xs font-semibold tabular-nums text-salvus-on-accent"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <section
          aria-label="Notifications"
          className="fixed inset-x-2 top-16 z-50 flex max-h-[75dvh] flex-col rounded-xl border border-salvus-border bg-salvus-surface text-salvus-text-primary shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 py-1 pl-4 pr-1">
            <h2 className="text-base font-semibold">Notifications</h2>
            <div className="flex items-center">
              {unreadCount > 0 && (
                <Button variant="quiet" size="sm" onClick={markAllAsRead}>
                  Mark all read
                </Button>
              )}
              <button
                type="button"
                onClick={close}
                aria-label="Close notifications"
                className="grid h-11 w-11 cursor-pointer place-items-center rounded-lg text-salvus-text-secondary hover:bg-salvus-surface-hover"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex gap-1 border-b border-salvus-border px-3 pb-2">
            {VIEWS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                onClick={() => setView(id)}
                className={cn(
                  'min-h-9 cursor-pointer rounded-lg px-3 text-sm font-medium',
                  view === id
                    ? 'bg-salvus-accent-bg text-salvus-accent-text'
                    : 'text-salvus-text-secondary hover:bg-salvus-surface-hover'
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">{content}</div>

          {isNotificationSupported() && (
            <div className="border-t border-salvus-border px-4 py-3">
              <Toggle
                id="browser-alerts"
                label="Alerts on this device"
                description="Also when Salvus is in another tab"
                checked={hasBrowserAlerts}
                onChange={toggleBrowserAlerts}
              />
            </div>
          )}
        </section>
      )}
    </div>
  )
}

export default NotificationCenter
