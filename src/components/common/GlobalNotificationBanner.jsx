import { useState, useEffect, useRef } from 'react'
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { subscribeNotifications } from '../../lib/notifications'

const ICONS = { error: CircleAlert, warning: TriangleAlert, success: CircleCheck }

export const GlobalNotificationBanner = () => {
  const [activeNotification, setActiveNotification] = useState(null)
  const timerRef = useRef(null)

  useEffect(() => {
    const unsubscribe = subscribeNotifications((notification) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      setActiveNotification(notification)

      if (notification && notification.duration > 0) {
        timerRef.current = setTimeout(() => {
          setActiveNotification((cur) => (cur?.id === notification.id ? null : cur))
        }, notification.duration)
      }
    })

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      unsubscribe()
    }
  }, [])

  if (!activeNotification) return null

  const getStyle = (type) => {
    switch (type) {
      case 'error':
        return 'bg-salvus-critical-bg border-salvus-critical-border text-salvus-critical-text shadow-md'
      case 'warning':
        return 'bg-salvus-warning-bg border-salvus-warning-border text-salvus-warning-text shadow-md'
      case 'success':
        return 'bg-salvus-safe-bg border-salvus-safe-border text-salvus-safe-text shadow-md'
      default:
        return 'bg-salvus-info-bg border-salvus-info-border text-salvus-info-text shadow-md'
    }
  }

  const Icon = ICONS[activeNotification.type] || Info

  return (
    <aside
      aria-label="System Notification"
      className="fixed top-16 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92%] animate-fadeIn pointer-events-none"
    >
      <div
        role={activeNotification.type === 'error' ? 'alert' : 'status'}
        className={`px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-sm font-medium pointer-events-auto ${getStyle(
          activeNotification.type
        )}`}
      >
        <div className="flex items-center gap-2.5">
          <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="leading-snug">{activeNotification.message}</span>
        </div>
        <button
          type="button"
          onClick={() => setActiveNotification(null)}
          aria-label="Dismiss notification"
          className="-my-1 -mr-3 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-lg hover:opacity-75"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </aside>
  )
}
