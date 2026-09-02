import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { NotificationContext } from './notificationContextDef'
import { useAuth } from '../hooks/useAuth'
import {
  fetchNotifications,
  fetchUnreadCount,
  markNotificationRead,
  markAllNotificationsRead,
  fetchNotificationDeliveries,
} from '../services/notificationService'
import { subscribeToEvent, onSocketReconnect } from '../lib/realtime/socket'
import { notify } from '../lib/notifications'
import { displayEmergencyBrowserNotification } from '../services/browserNotificationService'

export const NotificationProvider = ({ children }) => {
  const { user, isAuthenticated } = useAuth()
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [deliveries, setDeliveries] = useState([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)

  const isMountedRef = useRef(true)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  // -----------------------------------------------------------------------
  // 1. Authoritative Backend Fetch
  // -----------------------------------------------------------------------
  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated || !user) {
      setNotifications([])
      setUnreadCount(0)
      return
    }

    setIsLoading(true)
    setError(null)

    try {
      const [listResult, countResult] = await Promise.all([
        fetchNotifications({ limit: 50 }),
        fetchUnreadCount(),
      ])

      if (!isMountedRef.current) return

      if (listResult.success) {
        setNotifications(listResult.data)
      } else if (listResult.error) {
        setError(listResult.error.message)
      }

      if (countResult.success) {
        setUnreadCount(countResult.unreadCount)
      } else if (listResult.success) {
        // Fallback to list unread count if count endpoint failed
        setUnreadCount(listResult.unreadCount)
      }
    } catch (err) {
      if (isMountedRef.current) {
        setError(err.message || 'Failed to synchronize notifications.')
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false)
      }
    }
  }, [isAuthenticated, user])

  // Hydrate on login/auth change
  useEffect(() => {
    let ignore = false
    const hydrate = async () => {
      if (!isAuthenticated || !user) {
        setNotifications([])
        setUnreadCount(0)
        return
      }

      setIsLoading(true)
      setError(null)

      try {
        const [listResult, countResult] = await Promise.all([
          fetchNotifications({ limit: 50 }),
          fetchUnreadCount(),
        ])

        if (ignore) return

        if (listResult.success) {
          setNotifications(listResult.data)
        } else if (listResult.error) {
          setError(listResult.error.message)
        }

        if (countResult.success) {
          setUnreadCount(countResult.unreadCount)
        } else if (listResult.success) {
          setUnreadCount(listResult.unreadCount)
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || 'Failed to synchronize notifications.')
        }
      } finally {
        if (!ignore) {
          setIsLoading(false)
        }
      }
    }

    hydrate()

    return () => {
      ignore = true
    }
  }, [isAuthenticated, user])

  // -----------------------------------------------------------------------
  // 2. Realtime Socket.IO Subscriptions
  // -----------------------------------------------------------------------
  useEffect(() => {
    if (!isAuthenticated) return

    // A. New persistent notification pushed in real time
    const unsubscribeNew = subscribeToEvent('notification:new', (newNotif) => {
      if (!newNotif || !newNotif.id) return

      setNotifications((prev) => {
        // Deduplicate incoming realtime notification by ID
        if (prev.some((item) => item.id === newNotif.id)) {
          return prev
        }
        return [newNotif, ...prev]
      })

      // Authoritative unread increment
      setUnreadCount((prev) => prev + 1)

      // Transient presentation layer for high-priority emergency events
      if (newNotif.priority === 'CRITICAL' || newNotif.priority === 'URGENT') {
        const bannerType = newNotif.priority === 'CRITICAL' ? 'error' : 'warning'
        notify({
          message: `${newNotif.title}: ${newNotif.message}`,
          type: bannerType,
          duration: 6000,
        })
      } else if (newNotif.priority === 'IMPORTANT') {
        notify({
          message: `${newNotif.title}: ${newNotif.message}`,
          type: 'info',
          duration: 4000,
        })
      }

      // Native desktop browser notification for meaningful life-safety events
      const MEANINGFUL_BROWSER_TYPES = [
        'RESPONDER_ASSIGNED',
        'RESPONDER_EN_ROUTE',
        'RESPONDER_NEARBY',
        'RESPONDER_ON_SCENE',
        'CRITICAL_HAZARD_NEARBY',
        'AUTHORITY_NEW_CRITICAL_INCIDENT',
        'SOS_RECEIVED',
      ]

      if (MEANINGFUL_BROWSER_TYPES.includes(newNotif.type)) {
        displayEmergencyBrowserNotification(newNotif.title, {
          body: newNotif.message,
          tag: newNotif.id,
          onClick: () => {
            if (newNotif.incident_id) {
              const target =
                user?.role === 'AUTHORITY'
                  ? '/authority'
                  : `/citizen/emergency?incidentId=${newNotif.incident_id}`
              window.location.href = target
            }
          },
        })
      }
    })

    // B. Multi-tab read synchronization
    const unsubscribeRead = subscribeToEvent('notification:read', ({ notification_id }) => {
      if (!notification_id) return
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === notification_id
            ? { ...item, read_at: item.read_at || new Date().toISOString() }
            : item
        )
      )
      setUnreadCount((prev) => Math.max(0, prev - 1))
    })

    // C. Multi-tab all-read synchronization
    const unsubscribeAllRead = subscribeToEvent('notification:all_read', () => {
      const now = new Date().toISOString()
      setNotifications((prev) => prev.map((item) => ({ ...item, read_at: item.read_at || now })))
      setUnreadCount(0)
    })

    // D. Network reconnect recovery — rehydrate missed backend notifications
    const unsubscribeReconnect = onSocketReconnect(() => {
      console.log('[NotificationEngine] Realtime socket reconnected. Hydrating notifications…')
      refreshNotifications()
    })

    return () => {
      unsubscribeNew()
      unsubscribeRead()
      unsubscribeAllRead()
      unsubscribeReconnect()
    }
  }, [isAuthenticated, user?.role, refreshNotifications])

  // -----------------------------------------------------------------------
  // 3. User Actions
  // -----------------------------------------------------------------------
  const markAsRead = useCallback(
    async (notificationId) => {
      if (!notificationId) return

      // Optimistic UI update
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === notificationId
            ? { ...item, read_at: item.read_at || new Date().toISOString() }
            : item
        )
      )
      setUnreadCount((prev) => Math.max(0, prev - 1))

      // Persist to backend
      const res = await markNotificationRead(notificationId)
      if (!res.success) {
        // Revert if write failed
        refreshNotifications()
      }
    },
    [refreshNotifications]
  )

  const markAllAsRead = useCallback(async () => {
    // Optimistic UI update
    const now = new Date().toISOString()
    setNotifications((prev) => prev.map((item) => ({ ...item, read_at: item.read_at || now })))
    setUnreadCount(0)

    // Persist to backend
    const res = await markAllNotificationsRead()
    if (!res.success) {
      refreshNotifications()
    }
  }, [refreshNotifications])

  const refreshDeliveries = useCallback(
    async (incidentId = null) => {
      if (!isAuthenticated || !user) return
      const res = await fetchNotificationDeliveries(incidentId)
      if (res.success && isMountedRef.current) {
        setDeliveries(res.data)
      }
    },
    [isAuthenticated, user]
  )

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      deliveries,
      isLoading,
      error,
      markAsRead,
      markAllAsRead,
      refreshNotifications,
      refreshDeliveries,
    }),
    [
      notifications,
      unreadCount,
      deliveries,
      isLoading,
      error,
      markAsRead,
      markAllAsRead,
      refreshNotifications,
      refreshDeliveries,
    ]
  )

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>
}

export default NotificationContext
