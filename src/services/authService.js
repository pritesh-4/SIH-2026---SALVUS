/**
 * Authentication API service for Salvus.
 *
 * Centralizes all authentication-related API calls.
 * Uses the shared apiClient for automatic token attachment.
 */

import { apiClient, getAuthToken, setAuthToken, clearAuthToken, isHtmlPayload } from './api.js'
import { connectSocket, disconnectSocket } from '../lib/realtime/socket.js'

/**
 * Safely parse claims from a JWT token client-side without external dependencies.
 *
 * @param {string} token
 * @returns {Object|null}
 */
export const parseJwtPayload = (token) => {
  if (!token || typeof token !== 'string') return null
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    let jsonStr = ''
    if (typeof atob === 'function') {
      jsonStr = atob(base64)
    } else if (typeof globalThis !== 'undefined' && globalThis.Buffer) {
      jsonStr = globalThis.Buffer.from(base64, 'base64').toString('utf-8')
    } else {
      return null
    }
    return JSON.parse(jsonStr)
  } catch {
    return null
  }
}

/**
 * Validate backend login response payload against expected contract:
 * { access_token: string, token_type: string, user: { id: string, email: string, full_name: string, role: string }, expires_in: number }
 *
 * @param {any} data
 * @returns {{isValid: boolean, code?: string, message?: string, user?: Object, token?: string, expiresIn?: number}}
 */
export const validateLoginResponse = (data) => {
  if (!data || typeof data !== 'object') {
    if (isHtmlPayload(data)) {
      return {
        isValid: false,
        code: 'CONFIG_ERROR',
        message:
          'Backend API is unreachable or returned HTML instead of JSON. Verify VITE_API_URL configuration.',
      }
    }
    return {
      isValid: false,
      code: 'MALFORMED_RESPONSE',
      message: 'Authentication server returned an invalid or non-JSON response.',
    }
  }

  // 1. Validate Access Token
  if (
    !data.access_token ||
    typeof data.access_token !== 'string' ||
    data.access_token.trim().length === 0
  ) {
    return {
      isValid: false,
      code: 'MISSING_TOKEN',
      message: 'Authentication response is missing a valid access token.',
    }
  }

  // 2. Validate User Object
  const user = data.user
  if (!user || typeof user !== 'object') {
    return {
      isValid: false,
      code: 'INVALID_USER_DATA',
      message: 'Authentication response is missing user profile data.',
    }
  }

  const userId = user.id || user.user_id
  const userEmail = user.email
  const userRole = user.role
  const fullName = user.full_name || user.name

  if (!userId || !userEmail || !userRole) {
    return {
      isValid: false,
      code: 'INVALID_USER_DATA',
      message:
        'Authentication response contains an incomplete user record (missing id, email, or role).',
    }
  }

  return {
    isValid: true,
    user: {
      id: String(userId),
      email: String(userEmail),
      full_name: fullName || 'User',
      name: fullName || 'User',
      role: String(userRole).toUpperCase(),
    },
    token: data.access_token,
    expiresIn: typeof data.expires_in === 'number' ? data.expires_in : 604800,
  }
}

/**
 * Authenticate a user with email and password credentials.
 *
 * @param {string} email - User email address
 * @param {string} password - User password
 * @param {'CITIZEN'|'AUTHORITY'} portal - Side of the app to open
 * @returns {Promise<{success: boolean, data?: Object, error?: Object}>}
 */
export const loginUser = (email, password, portal) =>
  startSession('/api/auth/login', { email: email.trim().toLowerCase(), password, portal })

/**
 * Create a citizen account and sign in with it.
 */
export const registerUser = (fullName, email, password) =>
  startSession('/api/auth/register', {
    full_name: fullName.trim(),
    email: email.trim().toLowerCase(),
    password,
  })

/**
 * Set a new password. The server ends every session, this one too, and answers with a fresh
 * token, so the live connection has to sign in again.
 */
export const changePassword = async (currentPassword, newPassword) => {
  const result = await startSession('/api/auth/change-password', {
    current_password: currentPassword,
    new_password: newPassword,
  })
  if (result.success) {
    disconnectSocket()
    connectSocket()
  }
  return result
}

const startSession = async (path, credentials) => {
  try {
    const response = await apiClient.post(path, credentials)

    const validation = validateLoginResponse(response.data)
    if (!validation.isValid) {
      return {
        success: false,
        error: {
          code: validation.code,
          message: validation.message,
          status: response.status,
        },
      }
    }

    // Store the validated token for subsequent API calls
    setAuthToken(validation.token)

    return {
      success: true,
      data: {
        token: validation.token,
        user: validation.user,
        expiresIn: validation.expiresIn,
      },
    }
  } catch (error) {
    // 1. Check if backend returned HTML (e.g. from static host rewrite of /api/*)
    if (error.isHtmlResponse || error.code === 'ERR_INVALID_API_RESPONSE') {
      return {
        success: false,
        error: {
          code: 'CONFIG_ERROR',
          message:
            'Authentication service is unreachable or misconfigured (received HTML from static host). Verify VITE_API_URL configuration.',
          status: error.response?.status || 500,
        },
      }
    }

    // 2. Check for network / connection error (backend offline, CORS blocked, DNS failure)
    if (
      !error.response ||
      error.code === 'ERR_NETWORK' ||
      error.code === 'ECONNABORTED' ||
      (typeof error.message === 'string' && error.message.toLowerCase().includes('network error'))
    ) {
      return {
        success: false,
        error: {
          code: 'NETWORK_ERROR',
          message:
            'Unable to reach the authentication server. Please check your network connection or server status.',
          status: error.response?.status,
        },
      }
    }

    const status = error.response?.status

    // 3. Genuine 401 Unauthorized (credentials rejected by server)
    if (status === 401) {
      const backendMsg =
        error.response?.data?.detail?.error?.message ||
        error.response?.data?.detail?.message ||
        'Email or password is incorrect.'
      return {
        success: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: backendMsg,
          status: 401,
        },
      }
    }

    // 4. 404 Endpoint Not Found (API base URL pointing to wrong path or service)
    if (status === 404) {
      return {
        success: false,
        error: {
          code: 'CONFIG_ERROR',
          message:
            'Authentication endpoint not found on the server. Please verify the API base URL configuration.',
          status: 404,
        },
      }
    }

    // 5. 5xx Server Error
    if (status >= 500) {
      return {
        success: false,
        error: {
          code: 'SERVER_ERROR',
          message:
            'Authentication service is temporarily experiencing interruptions. Please try again.',
          status,
        },
      }
    }

    return {
      success: false,
      error: {
        code: 'AUTH_ERROR',
        message:
          error.response?.data?.error?.message ||
          error.response?.data?.detail?.error?.message ||
          error.response?.data?.detail?.message ||
          error.message ||
          'Unable to sign in. Please try again.',
        status,
      },
    }
  }
}

/**
 * Fetch the currently authenticated user's profile from the server.
 * Used to rehydrate session state on page reload.
 *
 * @returns {Promise<{success: boolean, data?: Object, error?: Object}>}
 */
export const fetchCurrentUser = async () => {
  try {
    const response = await apiClient.get('/api/auth/me')

    if (response.data?.success && response.data?.user) {
      const u = response.data.user
      return {
        success: true,
        data: {
          user: {
            id: u.user_id || u.id,
            email: u.email,
            name: u.name || u.full_name || 'User',
            full_name: u.full_name || u.name || 'User',
            role: u.role,
          },
          permissions: response.data.permissions || [],
        },
      }
    }

    return {
      success: false,
      error: {
        message: 'Invalid session response from server.',
        code: 'INVALID_SESSION',
      },
    }
  } catch (error) {
    const status = error.response?.status
    const isUnauthorized = status === 401 || status === 403
    const isNetwork =
      !error.response ||
      error.code === 'ERR_NETWORK' ||
      error.code === 'ECONNABORTED' ||
      (typeof error.message === 'string' && error.message.toLowerCase().includes('network error'))

    return {
      success: false,
      error: {
        message: error.message || 'Session validation failed.',
        code: isUnauthorized ? 'UNAUTHORIZED' : isNetwork ? 'NETWORK_ERROR' : 'SESSION_ERROR',
        status,
        isNetworkError: isNetwork,
      },
    }
  }
}

/**
 * Forget the local token, for example after the server has rejected it.
 */
export const logoutUser = () => {
  clearAuthToken()
}

/**
 * End the session on the server too, so a copied token stops working. Never blocks the sign-out:
 * the token is read before the caller clears it.
 */
export const endServerSession = () => {
  const token = getAuthToken()
  if (!token) return Promise.resolve()
  return apiClient
    .post('/api/auth/logout', null, { headers: { Authorization: `Bearer ${token}` } })
    .catch(() => {})
}
