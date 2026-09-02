/**
 * Web Notifications API Service for Salvus.
 *
 * Rules:
 * - Never request permission on initial page load.
 * - Explicit user-controlled opt-in with clear life-safety explanation.
 * - Persistent preference saved in localStorage.
 * - Click-to-navigate action focusing window and routing to the active incident.
 */

const STORAGE_KEY = 'salvus_browser_notifications_enabled'

export const isNotificationSupported = () => {
  return typeof window !== 'undefined' && 'Notification' in window
}

export const getNotificationPermission = () => {
  if (!isNotificationSupported()) return 'unsupported'
  return Notification.permission
}

export const isBrowserNotificationEnabled = () => {
  if (!isNotificationSupported()) return false
  if (Notification.permission !== 'granted') return false
  return localStorage.getItem(STORAGE_KEY) === 'true'
}

export const setBrowserNotificationEnabled = (enabled) => {
  if (typeof window === 'undefined') return
  localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false')
}

/**
 * Request notification permission via an explicit user action.
 *
 * @returns {Promise<'granted'|'denied'|'default'|'unsupported'>}
 */
export const requestNotificationPermission = async () => {
  if (!isNotificationSupported()) return 'unsupported'

  try {
    const permission = await Notification.requestPermission()
    if (permission === 'granted') {
      setBrowserNotificationEnabled(true)
    } else {
      setBrowserNotificationEnabled(false)
    }
    return permission
  } catch (err) {
    console.warn('[BrowserNotificationService] Permission request failed:', err)
    return Notification.permission
  }
}

/**
 * Display a native desktop browser notification for life-safety emergency events.
 *
 * @param {string} title - Concise headline
 * @param {Object} [options]
 * @param {string} [options.body] - Concise situational update
 * @param {string} [options.tag] - Deduplication tag preventing notification stacking
 * @param {Object} [options.data] - Contextual metadata (e.g. incidentId, role)
 * @param {Function} [options.onClick] - Navigation callback when user clicks notification
 */
export const displayEmergencyBrowserNotification = (title, { body, tag, data, onClick } = {}) => {
  if (!isBrowserNotificationEnabled()) return null

  try {
    const notif = new Notification(title, {
      body: body || '',
      tag: tag || undefined,
      data: data || {},
      icon: '/favicon.ico',
      requireInteraction: true, // Remains visible until acknowledged for critical events
    })

    notif.onclick = (event) => {
      try {
        window.focus()
      } catch {
        // Window focus might be blocked in some browser contexts
      }
      if (typeof onClick === 'function') {
        onClick(event)
      }
      notif.close()
    }

    return notif
  } catch (err) {
    console.warn('[BrowserNotificationService] Failed to display notification:', err)
    return null
  }
}
