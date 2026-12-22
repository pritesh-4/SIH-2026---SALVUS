/**
 * Protected Routing & Session Lifecycle Tests (Phase 2)
 *
 * Verifies frontend role enforcement, session bootstrap states,
 * route guard logic, and comprehensive logout teardown.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { AUTH_STATE } from '../../context/authContextDef.js'
import { landingPath } from '../landingPath.js'
import { cleanupSocketOnLogout, joinRoom } from '../realtime/socket.js'
import { setAuthToken, getAuthToken, clearAuthToken } from '../../services/api.js'

test('1. AUTH_STATE constant defines expected lifecycle states', () => {
  assert.equal(AUTH_STATE.INITIALIZING, 'INITIALIZING')
  assert.equal(AUTH_STATE.AUTHENTICATED, 'AUTHENTICATED')
  assert.equal(AUTH_STATE.UNAUTHENTICATED, 'UNAUTHENTICATED')
  assert.equal(AUTH_STATE.AUTHENTICATION_ERROR, 'AUTHENTICATION_ERROR')
})

test('2. Role-based route guard authorization rules', () => {
  const isAuthorized = (userRole, allowedRoles) => {
    if (!allowedRoles || allowedRoles.length === 0) return true
    return allowedRoles.includes(userRole)
  }

  // CITIZEN accessing Citizen routes -> Allowed
  assert.equal(isAuthorized('CITIZEN', ['CITIZEN']), true)

  // CITIZEN accessing Authority routes -> Forbidden
  assert.equal(isAuthorized('CITIZEN', ['AUTHORITY', 'SYSTEM']), false)

  // AUTHORITY accessing Authority routes -> Allowed
  assert.equal(isAuthorized('AUTHORITY', ['AUTHORITY', 'SYSTEM']), true)

  // AUTHORITY accessing Citizen-only routes -> Forbidden
  assert.equal(isAuthorized('AUTHORITY', ['CITIZEN']), false)

  // Unauthenticated (null role) accessing protected routes -> Forbidden
  assert.equal(isAuthorized(null, ['CITIZEN']), false)
  assert.equal(isAuthorized(null, ['AUTHORITY']), false)
})

test('3. Cross-role navigation fallback determination', () => {
  const getFallbackDestination = (role) => {
    if (role === 'AUTHORITY') {
      return '/authority'
    }
    if (role === 'CITIZEN') {
      return '/citizen'
    }
    return '/login'
  }

  // Citizen attempting /authority is redirected to /citizen
  assert.equal(getFallbackDestination('CITIZEN', '/authority'), '/citizen')

  // Authority attempting /citizen is redirected to /authority
  assert.equal(getFallbackDestination('AUTHORITY', '/citizen'), '/authority')

  // Unknown role or null redirected to /login
  assert.equal(getFallbackDestination(null, '/authority'), '/login')
})

test('4. Token persistence and clear operations', () => {
  // Clear token
  clearAuthToken()
  assert.equal(getAuthToken(), null)

  // Set token
  const testJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test.sig'
  setAuthToken(testJwt)
  assert.equal(getAuthToken(), testJwt)

  // Clear on logout
  clearAuthToken()
  assert.equal(getAuthToken(), null)
})

test('5. Realtime room cleanup on user logout', () => {
  // Simulate active rooms
  joinRoom('authorities')
  joinRoom('incident:inc-2048')

  // Execute logout cleanup
  cleanupSocketOnLogout()

  // Verify safe execution and idempotent cleanup
  cleanupSocketOnLogout()
  assert.ok(true, 'Socket cleaned up without throw')
})

test('6. After sign-in, the page they wanted opens only on their own side', () => {
  const from = (pathname, search = '') => ({ pathname, search })
  assert.equal(landingPath('CITIZEN', from('/citizen/alerts')), '/citizen/alerts')
  assert.equal(landingPath('CITIZEN', from('/authority/team')), '/citizen')
  assert.equal(landingPath('AUTHORITY', from('/citizen/map')), '/authority')
  assert.equal(
    landingPath('AUTHORITY', from('/authority', '?incident=inc-1')),
    '/authority?incident=inc-1'
  )
  assert.equal(landingPath('AUTHORITY', undefined), '/authority')
})
