import { apiClient, normalizeApiError } from './api.js'

/**
 * Notification REST client for Salvus authoritative notifications.
 */

/**
 * Fetch paginated notifications for the authenticated user.
 *
 * @param {Object} [options]
 * @param {boolean} [options.unreadOnly=false]
 * @param {number} [options.limit=50]
 * @param {number} [options.offset=0]
 */
export const fetchNotifications = async ({ unreadOnly = false, limit = 50, offset = 0 } = {}) => {
  try {
    const res = await apiClient.get('/api/notifications', {
      params: {
        unread_only: unreadOnly,
        limit,
        offset,
      },
    })
    return {
      success: true,
      data: res.data?.data || [],
      count: res.data?.count || 0,
      unreadCount: res.data?.unread_count || 0,
    }
  } catch (err) {
    return {
      success: false,
      data: [],
      count: 0,
      unreadCount: 0,
      error: normalizeApiError(err, 'Failed to fetch notifications'),
    }
  }
}

/**
 * Fetch direct unread badge count for authenticated user.
 */
export const fetchUnreadCount = async () => {
  try {
    const res = await apiClient.get('/api/notifications/unread-count')
    return {
      success: true,
      unreadCount: Number(res.data?.unread_count) || 0,
    }
  } catch (err) {
    return {
      success: false,
      unreadCount: 0,
      error: normalizeApiError(err, 'Failed to fetch unread notification count'),
    }
  }
}

/**
 * Mark a single notification as read on the backend.
 *
 * @param {string} notificationId
 */
export const markNotificationRead = async (notificationId) => {
  try {
    const res = await apiClient.patch(`/api/notifications/${notificationId}/read`)
    return {
      success: true,
      data: res.data,
    }
  } catch (err) {
    return {
      success: false,
      error: normalizeApiError(err, 'Failed to mark notification read'),
    }
  }
}

/**
 * Mark all unread notifications for authenticated user as read.
 */
export const markAllNotificationsRead = async () => {
  try {
    const res = await apiClient.post('/api/notifications/mark-all-read')
    return {
      success: true,
      updatedCount: res.data?.updated_count || 0,
    }
  } catch (err) {
    return {
      success: false,
      error: normalizeApiError(err, 'Failed to mark all notifications read'),
    }
  }
}

/**
 * Fetch external channel delivery tracking records.
 *
 * @param {string} [incidentId]
 */
export const fetchNotificationDeliveries = async (incidentId = null) => {
  try {
    const params = incidentId ? { incident_id: incidentId } : {}
    const res = await apiClient.get('/api/notifications/deliveries', { params })
    return {
      success: true,
      data: res.data?.data || [],
      count: res.data?.count || 0,
    }
  } catch (err) {
    return {
      success: false,
      data: [],
      count: 0,
      error: normalizeApiError(err, 'Failed to fetch notification deliveries'),
    }
  }
}
