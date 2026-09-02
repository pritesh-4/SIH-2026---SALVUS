import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useNotifications } from '../../hooks/useNotifications'
import { useAuth } from '../../hooks/useAuth'
import { Badge } from '../ui/Badge'
import {
  isNotificationSupported,
  isBrowserNotificationEnabled,
  requestNotificationPermission,
  setBrowserNotificationEnabled,
} from '../../services/browserNotificationService'

/**
 * Format relative timestamps for calm operational clarity.
 */
const formatRelativeTime = (isoString) => {
  if (!isoString) return ''
  const date = new Date(isoString)
  const now = new Date()
  const diffSec = Math.floor((now - date) / 1000)

  if (diffSec < 45) return 'Just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/**
 * High-Clarity Operational Notification Inbox & External Delivery Center.
 */
export const NotificationCenter = ({ align = 'right' }) => {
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

  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState('all') // 'all' | 'unread' | 'urgent' | 'deliveries'
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState(() =>
    isBrowserNotificationEnabled()
  )
  const panelRef = useRef(null)
  const triggerRef = useRef(null)

  const isSupported = isNotificationSupported()

  // Fetch external deliveries whenever drawer opens
  useEffect(() => {
    if (isOpen) {
      refreshDeliveries()
    }
  }, [isOpen, refreshDeliveries])

  const handleToggleOpen = () => {
    setIsOpen((prev) => {
      const next = !prev
      if (next) {
        setBrowserAlertsEnabled(isBrowserNotificationEnabled())
      }
      return next
    })
  }

  // Keyboard accessibility: Escape to dismiss
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen])

  // Click outside to close
  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (e) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target) &&
        !triggerRef.current?.contains(e.target)
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  // Count calculations
  const urgentCount = useMemo(() => {
    return notifications.filter((n) => n.priority === 'CRITICAL' || n.priority === 'URGENT').length
  }, [notifications])

  const filteredNotifications = useMemo(() => {
    if (activeTab === 'unread') {
      return notifications.filter((n) => !n.read_at)
    }
    if (activeTab === 'urgent') {
      return notifications.filter((n) => n.priority === 'CRITICAL' || n.priority === 'URGENT')
    }
    return notifications
  }, [notifications, activeTab])

  const handleNotificationClick = (item) => {
    if (!item.read_at) {
      markAsRead(item.id)
    }

    // Contextual navigation
    if (item.incident_id) {
      setIsOpen(false)
      if (role === 'AUTHORITY') {
        navigate('/authority')
      } else {
        navigate(`/citizen/emergency?incidentId=${item.incident_id}`)
      }
    }
  }

  const handleToggleBrowserAlerts = async () => {
    if (!isSupported) return

    if (!browserAlertsEnabled) {
      const result = await requestNotificationPermission()
      if (result === 'granted') {
        setBrowserAlertsEnabled(true)
      }
    } else {
      setBrowserNotificationEnabled(false)
      setBrowserAlertsEnabled(false)
    }
  }

  const getPriorityBadge = (priority) => {
    switch (priority) {
      case 'CRITICAL':
        return { variant: 'critical', icon: '🚨', label: 'CRITICAL' }
      case 'URGENT':
        return { variant: 'warning', icon: '⚡', label: 'URGENT' }
      case 'IMPORTANT':
        return { variant: 'info', icon: 'ℹ️', label: 'IMPORTANT' }
      default:
        return { variant: 'neutral', icon: '•', label: 'INFO' }
    }
  }

  return (
    <div className="relative inline-block text-left">
      {/* Operational Bell Trigger */}
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggleOpen}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
        className={`relative p-2 rounded-xl border transition-all duration-150 flex items-center justify-center cursor-pointer ${
          isOpen
            ? 'bg-salvus-surface-hover border-salvus-border-focused text-salvus-text-primary shadow-xs'
            : 'bg-salvus-surface hover:bg-salvus-surface-hover border-salvus-border text-salvus-text-secondary hover:text-salvus-text-primary shadow-xs'
        }`}
        title="Emergency Notifications Inbox & External Dispatch"
      >
        <svg
          className="w-4 h-4 sm:w-4.5 sm:h-4.5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>

        {/* Live Unread Badge */}
        {unreadCount > 0 && (
          <span
            className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-salvus-critical text-[10px] font-bold text-white flex items-center justify-center shadow-xs animate-fadeIn"
            aria-hidden="true"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Floating Operational Drawer / Popover Panel */}
      {isOpen && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Emergency Notifications"
          className={`absolute top-full mt-2 z-50 w-[350px] sm:w-[440px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-salvus-surface border border-salvus-border shadow-2xl backdrop-blur-xl flex flex-col max-h-[82vh] animate-fadeIn ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {/* Header */}
          <div className="p-3.5 sm:p-4 border-b border-salvus-border flex items-center justify-between gap-3 bg-salvus-surface/90 rounded-t-2xl">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-salvus-safe animate-pulse" />
              <h2 className="text-xs sm:text-sm font-bold tracking-tight text-salvus-text-primary">
                Operational Inbox
              </h2>
              {unreadCount > 0 && (
                <span className="text-[10px] font-semibold bg-salvus-critical/10 text-salvus-critical border border-salvus-critical/30 px-1.5 py-0.5 rounded-full">
                  {unreadCount} unread
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllAsRead}
                  className="text-[11px] font-medium text-salvus-text-muted hover:text-salvus-info transition-colors px-2 py-1 rounded hover:bg-salvus-muted cursor-pointer"
                  title="Mark all notifications as read"
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-lg text-salvus-text-muted hover:text-salvus-text-primary hover:bg-salvus-muted transition-colors cursor-pointer"
                aria-label="Close notifications panel"
              >
                ✕
              </button>
            </div>
          </div>

          {/* User-Controlled Browser Notification Opt-In Banner */}
          {isSupported && (
            <div className="px-3.5 py-2 bg-salvus-muted/40 border-b border-salvus-border/60 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 text-salvus-text-secondary leading-snug">
                <span className="text-xs">🖥️</span>
                <span>
                  {browserAlertsEnabled
                    ? 'Desktop alerts active in background'
                    : 'Get life-safety alerts in background'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleToggleBrowserAlerts}
                className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap cursor-pointer shadow-2xs text-[10px] ${
                  browserAlertsEnabled
                    ? 'bg-salvus-safe/10 text-salvus-safe border border-salvus-safe/30 hover:bg-salvus-safe/20'
                    : 'bg-salvus-info text-white hover:bg-salvus-info/90'
                }`}
              >
                {browserAlertsEnabled ? 'Active (ON)' : 'Enable'}
              </button>
            </div>
          )}

          {/* Filter Tabs */}
          <div className="flex items-center px-3 pt-2 pb-1 border-b border-salvus-border/60 bg-salvus-muted/30 text-xs gap-1 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'all'
                  ? 'bg-salvus-surface text-salvus-text-primary shadow-2xs font-semibold'
                  : 'text-salvus-text-muted hover:text-salvus-text-secondary'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('unread')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'unread'
                  ? 'bg-salvus-surface text-salvus-text-primary shadow-2xs font-semibold'
                  : 'text-salvus-text-muted hover:text-salvus-text-secondary'
              }`}
            >
              Unread ({unreadCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('urgent')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'urgent'
                  ? 'bg-salvus-surface text-salvus-text-primary shadow-2xs font-semibold'
                  : 'text-salvus-text-muted hover:text-salvus-text-secondary'
              }`}
            >
              Urgent ({urgentCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('deliveries')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'deliveries'
                  ? 'bg-salvus-surface text-salvus-text-primary shadow-2xs font-semibold'
                  : 'text-salvus-text-muted hover:text-salvus-text-secondary'
              }`}
              title="Inspect external SMS and carrier delivery logs"
            >
              SMS Logs ({deliveries.length})
            </button>
          </div>

          {/* Panel Content Area */}
          <div className="flex-1 overflow-y-auto p-2 sm:p-3 space-y-2 selection:bg-salvus-info selection:text-white">
            {/* View A: External SMS Delivery Logs Tab */}
            {activeTab === 'deliveries' ? (
              deliveries.length === 0 ? (
                <div className="p-8 text-center text-xs text-salvus-text-muted flex flex-col items-center gap-2">
                  <span className="text-2xl">📱</span>
                  <span className="font-semibold text-salvus-text-secondary">
                    No external SMS dispatches
                  </span>
                  <span className="text-[11px] leading-relaxed max-w-[260px]">
                    Emergency contact alerts triggered during SOS beacons will appear here with
                    transparent delivery status.
                  </span>
                </div>
              ) : (
                deliveries.map((del) => (
                  <div
                    key={del.id}
                    className="p-3 rounded-xl border border-salvus-border bg-salvus-surface shadow-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge
                          variant={del.is_demo ? 'warning' : 'safe'}
                          size="sm"
                          className="font-bold text-[10px]"
                        >
                          {del.is_demo ? 'SIMULATED DEMO SMS' : 'REAL CARRIER SMS'}
                        </Badge>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-salvus-muted text-salvus-text-secondary">
                          {del.status}
                        </span>
                      </div>
                      <span className="text-[10px] text-salvus-text-muted font-mono">
                        {formatRelativeTime(del.created_at)}
                      </span>
                    </div>

                    <div className="text-xs text-salvus-text-primary">
                      <span>Destination: </span>
                      <span className="font-mono font-semibold">{del.recipient_phone}</span>
                    </div>

                    {del.error_message && (
                      <p className="text-[11px] text-salvus-critical bg-salvus-critical/10 p-1.5 rounded">
                        {del.error_message}
                      </p>
                    )}
                  </div>
                ))
              )
            ) : isLoading && notifications.length === 0 ? (
              /* View B: Loading */
              <div className="p-8 text-center text-salvus-text-muted text-xs flex flex-col items-center gap-2">
                <div className="h-5 w-5 border-2 border-salvus-info border-t-transparent rounded-full animate-spin" />
                <span>Synchronizing operational events…</span>
              </div>
            ) : filteredNotifications.length === 0 ? (
              /* View C: Empty */
              <div className="p-8 text-center text-xs text-salvus-text-muted flex flex-col items-center gap-2">
                <span className="text-2xl">🛡️</span>
                <span className="font-semibold text-salvus-text-secondary">
                  {activeTab === 'unread'
                    ? 'No unread notifications'
                    : activeTab === 'urgent'
                      ? 'No urgent operational alerts'
                      : 'No notifications logged'}
                </span>
                <span className="text-[11px] leading-relaxed max-w-[240px]">
                  All disaster intelligence channels and rescue telemetry are normal.
                </span>
              </div>
            ) : (
              /* View D: Notifications List */
              filteredNotifications.map((item) => {
                const isUnread = !item.read_at
                const priorityMeta = getPriorityBadge(item.priority)

                return (
                  <div
                    key={item.id}
                    onClick={() => handleNotificationClick(item)}
                    className={`group relative p-3 rounded-xl border transition-all duration-150 cursor-pointer ${
                      isUnread
                        ? 'bg-salvus-surface border-salvus-border hover:border-salvus-info/50 shadow-xs'
                        : 'bg-salvus-muted/40 border-salvus-border/40 hover:bg-salvus-surface opacity-80 hover:opacity-100'
                    }`}
                  >
                    {/* Unread Left Border Indicator */}
                    {isUnread && (
                      <span
                        className={`absolute left-0 top-3 bottom-3 w-1 rounded-r ${
                          item.priority === 'CRITICAL'
                            ? 'bg-salvus-critical'
                            : item.priority === 'URGENT'
                              ? 'bg-salvus-warning'
                              : 'bg-salvus-info'
                        }`}
                      />
                    )}

                    <div className="flex items-start justify-between gap-2 pl-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge
                          variant={priorityMeta.variant}
                          size="sm"
                          className="font-bold text-[10px]"
                        >
                          <span>{priorityMeta.icon}</span>
                          <span>{priorityMeta.label}</span>
                        </Badge>
                        <span className="text-[10px] font-mono text-salvus-text-muted uppercase">
                          {item.type.replace(/_/g, ' ')}
                        </span>
                      </div>

                      <span className="text-[10px] text-salvus-text-muted font-mono whitespace-nowrap">
                        {formatRelativeTime(item.created_at)}
                      </span>
                    </div>

                    <div className="mt-1.5 pl-1.5">
                      <h3
                        className={`text-xs sm:text-[13px] tracking-tight leading-snug ${
                          isUnread
                            ? 'font-bold text-salvus-text-primary'
                            : 'font-medium text-salvus-text-secondary'
                        }`}
                      >
                        {item.title}
                      </h3>
                      <p className="text-xs text-salvus-text-secondary mt-1 leading-relaxed">
                        {item.message}
                      </p>
                    </div>

                    <div className="mt-2 pl-1.5 flex items-center justify-between text-[11px] text-salvus-text-muted">
                      {item.incident_id ? (
                        <span className="text-salvus-info font-medium hover:underline flex items-center gap-1">
                          <span>View Emergency</span>
                          <span>→</span>
                        </span>
                      ) : (
                        <span />
                      )}

                      {isUnread && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            markAsRead(item.id)
                          }}
                          className="hover:text-salvus-text-primary transition-colors text-[10px] font-medium px-1.5 py-0.5 rounded hover:bg-salvus-muted cursor-pointer"
                          title="Mark read"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default NotificationCenter
