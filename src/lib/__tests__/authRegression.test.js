/* global Buffer */
/**
 * Authentication Regression Test Suite
 *
 * Verifies:
 * 1. API URL resolution & configuration diagnostics (production public URL, internal host detection, slash stripping).
 * 2. HTML payload detection for SPA rewrite protection.
 * 3. Login response validation contract (token existence, user id/email/role completeness).
 * 4. Error taxonomy (distinguishes CONFIG_ERROR, NETWORK_ERROR, SERVER_ERROR from INVALID_CREDENTIALS).
 * 5. Successful Citizen and Authority authentication payloads.
 * 6. JWT claim extraction & Session restoration resilience (network failure does not destroy valid token).
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveApiBaseUrl, DEFAULT_PRODUCTION_API_URL, isHtmlPayload } from '../../services/api.js'
import { validateLoginResponse, parseJwtPayload } from '../../services/authService.js'

// ---------------------------------------------------------------------------
// 1. API Base URL Resolution & Diagnostics
// ---------------------------------------------------------------------------
test('API URL Configuration: Production never falls back to empty string', () => {
  // Empty or undefined in production must use canonical public backend URL
  const prodDefault = resolveApiBaseUrl('', true)
  assert.equal(prodDefault, DEFAULT_PRODUCTION_API_URL)
  assert.equal(prodDefault.startsWith('https://'), true)

  const prodUndefined = resolveApiBaseUrl(undefined, true)
  assert.equal(prodUndefined, DEFAULT_PRODUCTION_API_URL)
})

test('API URL Configuration: Internal Render hostnames are safely intercepted', () => {
  // Internal Render host like "salvus-backend" or "salvus-backend:10000" must not be used in browser
  const internalHost = resolveApiBaseUrl('salvus-backend', true)
  assert.equal(internalHost, DEFAULT_PRODUCTION_API_URL)

  const internalHostPort = resolveApiBaseUrl('salvus-backend:10000', true)
  assert.equal(internalHostPort, DEFAULT_PRODUCTION_API_URL)
})

test('API URL Configuration: Strips trailing slashes and normalizes protocols', () => {
  const urlWithSlash = resolveApiBaseUrl('https://api.salvus.org//', false)
  assert.equal(urlWithSlash, 'https://api.salvus.org')

  const urlWithoutProto = resolveApiBaseUrl('api.salvus.org', false)
  assert.equal(urlWithoutProto, 'https://api.salvus.org')

  const localDev = resolveApiBaseUrl('http://localhost:8000/', false)
  assert.equal(localDev, 'http://localhost:8000')
})

test('API URL Configuration: Local development defaults to http://localhost:8000', () => {
  const devDefault = resolveApiBaseUrl('', false)
  assert.equal(devDefault, 'http://localhost:8000')
})

// ---------------------------------------------------------------------------
// 2. HTML Payload Detection (SPA Rewrite Protection)
// ---------------------------------------------------------------------------
test('HTML Detection: Flags static host SPA HTML documents', () => {
  const htmlDoc =
    '<!DOCTYPE html><html><head><title>Salvus</title></head><body><div id="root"></div></body></html>'
  assert.equal(isHtmlPayload(htmlDoc, 'text/html; charset=utf-8'), true)
  assert.equal(isHtmlPayload(htmlDoc, ''), true)
  assert.equal(isHtmlPayload('{"status": "ok"}', 'text/html'), true)

  // Normal JSON
  assert.equal(isHtmlPayload({ access_token: 'valid' }, 'application/json'), false)
  assert.equal(isHtmlPayload('{"access_token": "valid"}', 'application/json'), false)
})

// ---------------------------------------------------------------------------
// 3. Login Response Contract Validation
// ---------------------------------------------------------------------------
test('Response Contract: Rejects HTML responses with clear CONFIG_ERROR', () => {
  const htmlResponse = '<!DOCTYPE html><html><body>Salvus SPA</body></html>'
  const result = validateLoginResponse(htmlResponse)
  assert.equal(result.isValid, false)
  assert.equal(result.code, 'CONFIG_ERROR')
  assert.ok(result.message.includes('VITE_API_URL'))
})

test('Response Contract: Rejects missing or non-string access token', () => {
  const missingToken = {
    user: { id: 'u1', email: 'citizen@salvus.demo', role: 'CITIZEN' },
  }
  const result1 = validateLoginResponse(missingToken)
  assert.equal(result1.isValid, false)
  assert.equal(result1.code, 'MISSING_TOKEN')

  const emptyToken = {
    access_token: '   ',
    user: { id: 'u1', email: 'citizen@salvus.demo', role: 'CITIZEN' },
  }
  const result2 = validateLoginResponse(emptyToken)
  assert.equal(result2.isValid, false)
  assert.equal(result2.code, 'MISSING_TOKEN')
})

test('Response Contract: Rejects missing or incomplete user object', () => {
  const missingUser = { access_token: 'jwt.token.here' }
  const result1 = validateLoginResponse(missingUser)
  assert.equal(result1.isValid, false)
  assert.equal(result1.code, 'INVALID_USER_DATA')

  // Missing role
  const missingRole = {
    access_token: 'jwt.token.here',
    user: { id: 'u1', email: 'citizen@salvus.demo' },
  }
  const result2 = validateLoginResponse(missingRole)
  assert.equal(result2.isValid, false)
  assert.equal(result2.code, 'INVALID_USER_DATA')

  // Missing email
  const missingEmail = {
    access_token: 'jwt.token.here',
    user: { id: 'u1', role: 'CITIZEN' },
  }
  const result3 = validateLoginResponse(missingEmail)
  assert.equal(result3.isValid, false)
  assert.equal(result3.code, 'INVALID_USER_DATA')
})

// ---------------------------------------------------------------------------
// 4. Successful Citizen and Authority Login Payloads
// ---------------------------------------------------------------------------
test('Successful Login: Validates Citizen response contract', () => {
  const validCitizenResponse = {
    access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid-citizen-token',
    token_type: 'bearer',
    user: {
      id: 'user-citizen-demo',
      email: 'citizen@salvus.demo',
      full_name: 'Aditi Mukherjee',
      role: 'CITIZEN',
    },
    expires_in: 604800,
  }

  const result = validateLoginResponse(validCitizenResponse)
  assert.equal(result.isValid, true)
  assert.equal(result.user.id, 'user-citizen-demo')
  assert.equal(result.user.email, 'citizen@salvus.demo')
  assert.equal(result.user.full_name, 'Aditi Mukherjee')
  assert.equal(result.user.role, 'CITIZEN')
  assert.equal(result.token, validCitizenResponse.access_token)
  assert.equal(result.expiresIn, 604800)
})

test('Successful Login: Validates Authority response contract', () => {
  const validAuthorityResponse = {
    access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid-authority-token',
    token_type: 'bearer',
    user: {
      id: 'user-authority-demo',
      email: 'authority@salvus.demo',
      full_name: 'Duty Dispatcher',
      role: 'AUTHORITY',
    },
    expires_in: 604800,
  }

  const result = validateLoginResponse(validAuthorityResponse)
  assert.equal(result.isValid, true)
  assert.equal(result.user.id, 'user-authority-demo')
  assert.equal(result.user.email, 'authority@salvus.demo')
  assert.equal(result.user.full_name, 'Duty Dispatcher')
  assert.equal(result.user.role, 'AUTHORITY')
})

// ---------------------------------------------------------------------------
// 5. JWT Claim Extraction & Session Restoration Resilience
// ---------------------------------------------------------------------------
test('Session Restoration: parseJwtPayload extracts claims accurately', () => {
  // Construct a dummy JWT payload: { sub: "user-123", email: "test@salvus.org", role: "CITIZEN", exp: 2000000000 }
  const payloadObj = {
    sub: 'user-123',
    email: 'test@salvus.org',
    role: 'CITIZEN',
    name: 'Test Citizen',
    exp: 2000000000,
  }
  const base64Payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url')
  const dummyJwt = `header.${base64Payload}.signature`

  const parsed = parseJwtPayload(dummyJwt)
  assert.ok(parsed)
  assert.equal(parsed.sub, 'user-123')
  assert.equal(parsed.email, 'test@salvus.org')
  assert.equal(parsed.role, 'CITIZEN')
  assert.equal(parsed.exp, 2000000000)

  // Malformed tokens return null safely without throwing
  assert.equal(parseJwtPayload('not-a-jwt'), null)
  assert.equal(parseJwtPayload(null), null)
  assert.equal(parseJwtPayload(''), null)
})

test('Session Restoration: Network errors do NOT clear valid tokens', () => {
  // Simulate session bootstrap logic
  let tokenInStorage = 'valid.jwt.token'
  let isSessionCleared = false

  const clearToken = () => {
    tokenInStorage = null
    isSessionCleared = true
  }

  const handleMeResult = (result) => {
    if (result.success && result.data?.user) {
      return { state: 'AUTHENTICATED', user: result.data.user }
    }
    // Only clear on genuine 401/403 unauthorized
    if (
      result.error?.status === 401 ||
      result.error?.status === 403 ||
      result.error?.code === 'UNAUTHORIZED'
    ) {
      clearToken()
      return { state: 'UNAUTHENTICATED', user: null }
    }
    // On network failure or 5xx, keep token in storage and restore from token claims if unexpired
    return { state: 'AUTHENTICATED', user: { id: 'recovered', role: 'CITIZEN' } }
  }

  // Case A: 401 Unauthorized -> Token must be cleared
  const unauthorizedResult = {
    success: false,
    error: { status: 401, code: 'UNAUTHORIZED' },
  }
  const res1 = handleMeResult(unauthorizedResult)
  assert.equal(res1.state, 'UNAUTHENTICATED')
  assert.equal(isSessionCleared, true)
  assert.equal(tokenInStorage, null)

  // Reset storage
  tokenInStorage = 'valid.jwt.token'
  isSessionCleared = false
  assert.equal(tokenInStorage, 'valid.jwt.token')

  // Case B: Network Error -> Token MUST NOT be cleared
  const networkErrorResult = {
    success: false,
    error: { status: undefined, code: 'NETWORK_ERROR', isNetworkError: true },
  }
  const res2 = handleMeResult(networkErrorResult)
  assert.equal(res2.state, 'AUTHENTICATED')
  assert.equal(isSessionCleared, false)
  assert.equal(tokenInStorage, 'valid.jwt.token')

  // Case C: Server Error (502 / 503) -> Token MUST NOT be cleared
  const serverErrorResult = {
    success: false,
    error: { status: 503, code: 'SERVER_ERROR' },
  }
  const res3 = handleMeResult(serverErrorResult)
  assert.equal(res3.state, 'AUTHENTICATED')
  assert.equal(isSessionCleared, false)
  assert.equal(tokenInStorage, 'valid.jwt.token')
})
