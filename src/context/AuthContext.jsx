/**
 * AuthContext — Centralized authentication session state & routing engine for Salvus.
 *
 * This is the SINGLE source of truth for authentication state in the frontend.
 * Enforces explicit authentication lifecycle states:
 * - INITIALIZING: Verifying existing token against server /me
 * - AUTHENTICATED: Real, verified user session active
 * - UNAUTHENTICATED: No active session (render login / public)
 * - AUTHENTICATION_ERROR: Failed authentication attempt
 *
 * Provides:
 * - authState     — Current lifecycle state (INITIALIZING | AUTHENTICATED | UNAUTHENTICATED | AUTHENTICATION_ERROR)
 * - user          — Verified identity object { id, email, name, role } | null
 * - role          — Shortcut for user?.role
 * - isAuthenticated — boolean (true strictly when AUTHENTICATED)
 * - isLoading     — boolean (true strictly when INITIALIZING)
 * - error         — Human-readable error string | null
 * - login(email, password) — Authenticate credentials & route to role home
 * - register(fullName, email, password) — Create a citizen account & route to role home
 * - logout()      — Terminate session, clean up realtime, and route to /login
 */

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  loginUser,
  registerUser,
  fetchCurrentUser,
  logoutUser,
  endServerSession,
  parseJwtPayload,
} from '../services/authService'
import { getAuthToken } from '../services/api'
import { cleanupSocketOnLogout } from '../lib/realtime/socket'
import { AuthContext, AUTH_STATE } from './authContextDef'

export { AUTH_STATE }

export const AuthProvider = ({ children }) => {
  const [authState, setAuthState] = useState(AUTH_STATE.INITIALIZING)
  const [user, setUser] = useState(null)
  const [error, setError] = useState(null)
  const navigate = useNavigate()
  const location = useLocation()

  // -----------------------------------------------------------------------
  // 1. Session Bootstrap on App Startup
  // -----------------------------------------------------------------------
  useEffect(() => {
    let isCancelled = false

    const bootstrapSession = async () => {
      const token = getAuthToken()
      if (!token) {
        if (!isCancelled) {
          setAuthState(AUTH_STATE.UNAUTHENTICATED)
          setUser(null)
        }
        return
      }

      // Check client-side expiry first
      const tokenPayload = parseJwtPayload(token)
      const isExpired = Boolean(tokenPayload?.exp && tokenPayload.exp * 1000 < Date.now())

      if (isExpired) {
        cleanupSocketOnLogout()
        logoutUser()
        if (!isCancelled) {
          setUser(null)
          setAuthState(AUTH_STATE.UNAUTHENTICATED)
        }
        return
      }

      try {
        // Authoritatively verify token and reconstruct user identity from server
        const result = await fetchCurrentUser()
        if (isCancelled) return

        if (result.success && result.data?.user) {
          setUser({
            id: result.data.user.id,
            email: result.data.user.email,
            name: result.data.user.name,
            role: result.data.user.role,
          })
          setAuthState(AUTH_STATE.AUTHENTICATED)
        } else if (
          result.error?.status === 401 ||
          result.error?.status === 403 ||
          result.error?.code === 'UNAUTHORIZED'
        ) {
          // Only clear invalid or expired token when the server actually establishes that it is unauthorized
          cleanupSocketOnLogout()
          logoutUser()
          setUser(null)
          setAuthState(AUTH_STATE.UNAUTHENTICATED)
        } else {
          // Temporary backend / network failure during /api/auth/me:
          // Do NOT destroy potentially valid session on transient server errors!
          if (tokenPayload && tokenPayload.sub && tokenPayload.role) {
            setUser({
              id: tokenPayload.sub,
              email: tokenPayload.email || '',
              name: tokenPayload.name || tokenPayload.role,
              role: tokenPayload.role,
            })
            setAuthState(AUTH_STATE.AUTHENTICATED)
          } else {
            setAuthState(AUTH_STATE.UNAUTHENTICATED)
          }
        }
      } catch {
        if (!isCancelled) {
          // Retain session if token payload is unexpired and valid
          if (tokenPayload && tokenPayload.sub && tokenPayload.role && !isExpired) {
            setUser({
              id: tokenPayload.sub,
              email: tokenPayload.email || '',
              name: tokenPayload.name || tokenPayload.role,
              role: tokenPayload.role,
            })
            setAuthState(AUTH_STATE.AUTHENTICATED)
          } else {
            setAuthState(AUTH_STATE.UNAUTHENTICATED)
          }
        }
      }
    }

    bootstrapSession()
    return () => {
      isCancelled = true
    }
  }, [])

  // -----------------------------------------------------------------------
  // 2. Centralized 401 Handler (Intercepted by api.js)
  // -----------------------------------------------------------------------
  useEffect(() => {
    const handleUnauthorized = () => {
      cleanupSocketOnLogout()
      logoutUser()
      setUser(null)
      setError(null)
      setAuthState(AUTH_STATE.UNAUTHENTICATED)
      navigate('/login', { replace: true, state: { reason: 'SESSION_EXPIRED' } })
    }

    window.addEventListener('salvus:auth:unauthorized', handleUnauthorized)
    return () => window.removeEventListener('salvus:auth:unauthorized', handleUnauthorized)
  }, [navigate])

  // -----------------------------------------------------------------------
  // 3. Login & Registration
  // -----------------------------------------------------------------------
  const enterWith = useCallback(
    async (request) => {
      setError(null)

      const result = await request

      if (result.success && result.data?.user) {
        const authenticatedUser = {
          id: result.data.user.id,
          email: result.data.user.email,
          name: result.data.user.full_name || result.data.user.name,
          role: result.data.user.role,
        }

        setUser(authenticatedUser)
        setAuthState(AUTH_STATE.AUTHENTICATED)

        // Route strictly based on server-derived role
        const role = authenticatedUser.role
        const defaultPath = role === 'AUTHORITY' ? '/authority' : '/citizen'

        // Check if there was an intended redirect target matching role
        const from = location.state?.from?.pathname
        let destination = defaultPath

        if (from && from !== '/login' && from !== '/') {
          const isCitizenPath = from.startsWith('/citizen')
          const isAuthorityPath = from.startsWith('/authority')

          if (role === 'CITIZEN' && isCitizenPath) {
            destination = from
          } else if (role === 'AUTHORITY' && isAuthorityPath) {
            destination = from
          }
        }

        navigate(destination, { replace: true })
        return { success: true, role }
      }

      setAuthState(AUTH_STATE.AUTHENTICATION_ERROR)
      const errorMessage = result.error?.message || 'Salvus is temporarily unable to sign you in.'
      setError(errorMessage)
      return { success: false, error: errorMessage, code: result.error?.code }
    },
    [navigate, location]
  )

  const login = useCallback((email, password) => enterWith(loginUser(email, password)), [enterWith])
  const register = useCallback(
    (fullName, email, password) => enterWith(registerUser(fullName, email, password)),
    [enterWith]
  )

  // -----------------------------------------------------------------------
  // 4. Logout & Comprehensive Teardown
  // -----------------------------------------------------------------------
  const logout = useCallback(() => {
    endServerSession()
    cleanupSocketOnLogout()
    logoutUser()
    setUser(null)
    setError(null)
    setAuthState(AUTH_STATE.UNAUTHENTICATED)
    navigate('/login', { replace: true })
  }, [navigate])

  // -----------------------------------------------------------------------
  // 5. Memoized Context Value
  // -----------------------------------------------------------------------
  const value = useMemo(
    () => ({
      authState,
      user,
      role: user?.role || null,
      isAuthenticated: authState === AUTH_STATE.AUTHENTICATED && !!user,
      isLoading: authState === AUTH_STATE.INITIALIZING,
      error,
      login,
      register,
      logout,
    }),
    [authState, user, error, login, register, logout]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export default AuthContext
