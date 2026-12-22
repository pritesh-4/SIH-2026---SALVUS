import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  fetchActiveIncident,
  updateIncidentStatus,
  fetchIncidentAssignments,
  fetchResponders,
} from '../../../services/api'
import { fetchEmergencyContacts } from '../../../services/profileService'
import {
  joinRoom,
  leaveRoom,
  subscribeToEvent,
  onSocketStatusChange,
} from '../../../lib/realtime/socket'
import {
  watchEmergencyLocation,
  createLocationModel,
  formatCoordinates,
  INITIAL_LOCATION_STATE,
} from '../../../lib/location'
import {
  EMERGENCY_STATE,
  normalizeToUiState,
  validateTransition,
  isTerminalState,
  shouldAcceptStatusUpdate,
  hasUnitAssigned,
  incidentStateFromEvent,
} from '../../../lib/stateMachine'
import {
  EMERGENCY_CACHE_KEY,
  saveEmergencyCache,
  loadEmergencyCache,
  clearEmergencyCache,
  isCacheStale,
} from '../../../lib/emergencyCache'
import {
  broadcastEmergencyEvent,
  subscribeEmergencyBroadcast,
  EMERGENCY_BROADCAST_EVENTS,
} from '../../../lib/emergencyBroadcast'

/**
 * Follows one SOS from "received" to "closed". The server is the source of truth: the cache only
 * bridges the time until it answers, and everything returned here comes from it.
 */
export const useEmergencyState = (activeIncidentId = null) => {
  // 1. Initial non-blocking hydration: Load recovery hint from cache immediately to prevent layout pop
  const cachedRecoveryHint = useMemo(() => loadEmergencyCache(), [])

  const [incidentId, setIncidentId] = useState(() => {
    return activeIncidentId || cachedRecoveryHint?.incidentId || null
  })
  const effectiveIncidentId = activeIncidentId || incidentId

  const [liveIncident, setLiveIncident] = useState(() => cachedRecoveryHint?.cachedIncident || null)
  const [assignedResponder, setAssignedResponder] = useState(
    () => cachedRecoveryHint?.cachedResponder || null
  )
  const [currentState, setCurrentState] = useState(() => {
    if (cachedRecoveryHint?.lastKnownStatus) {
      return normalizeToUiState(cachedRecoveryHint.lastKnownStatus)
    }
    return EMERGENCY_STATE.SOS_ACTIVE
  })

  // Explicit rehydration tracking to eliminate UI ambiguity & avoid premature safe/home flashes
  const [isRehydrating, setIsRehydrating] = useState(true)
  const [rehydrationOutcome, setRehydrationOutcome] = useState(() => {
    if (cachedRecoveryHint?.incidentId) return 'restoring_hint'
    return null
  }) // 'rehydrated' | 'no_active_emergency' | 'resolved' | 'cancelled' | 'offline_unconfirmed' | 'restoring_hint' | null

  const [lastSyncedAt, setLastSyncedAt] = useState(() => cachedRecoveryHint?.lastSyncedAt || null)
  const [reconnectRestoredNotice, setReconnectRestoredNotice] = useState(false)
  const [connectivityStatus, setConnectivityStatus] = useState('CONNECTED') // CONNECTED, LIMITED_CONNECTION, OFFLINE, RECONNECTING
  const [userLocation, setUserLocation] = useState(
    () => cachedRecoveryHint?.cachedUserLocation || INITIAL_LOCATION_STATE
  )

  const [emergencyContacts, setEmergencyContacts] = useState([])

  const stopLocationWatchRef = useRef(null)
  const assignedResponderRef = useRef(assignedResponder)
  const currentStateRef = useRef(currentState)
  const liveIncidentRef = useRef(liveIncident)
  const processedEventsRef = useRef(new Set())
  const prevConnStatusRef = useRef(connectivityStatus)
  const reconnectNoticeTimerRef = useRef(null)

  useEffect(() => {
    assignedResponderRef.current = assignedResponder
  }, [assignedResponder])

  useEffect(() => {
    currentStateRef.current = currentState
  }, [currentState])

  useEffect(() => {
    liveIncidentRef.current = liveIncident
  }, [liveIncident])

  useEffect(() => {
    let isMounted = true
    fetchEmergencyContacts().then((result) => {
      if (isMounted && result.success && Array.isArray(result.data)) {
        setEmergencyContacts(result.data)
      }
    })
    return () => {
      isMounted = false
    }
  }, [])

  // -------------------------------------------------------------------------
  // 2. Unified Authoritative Rehydration Engine: rehydrateEmergency(incidentId)
  // -------------------------------------------------------------------------
  const rehydrateEmergency = useCallback(
    async (targetId = null, isSilentBackground = false) => {
      if (!isSilentBackground) {
        setIsRehydrating(true)
      }

      try {
        const idToQuery = targetId || effectiveIncidentId || undefined
        const result = await fetchActiveIncident({ incidentId: idToQuery })

        if (result.success) {
          if (result.data) {
            const inc = result.data
            const authoritativeUiState = normalizeToUiState(inc.status)

            // If incident is terminal on server, reflect it authoritatively and clean cache
            if (
              result.isTerminal ||
              isTerminalState(authoritativeUiState) ||
              isTerminalState(inc.status)
            ) {
              setIncidentId(inc.id)
              setLiveIncident(inc)
              setCurrentState(authoritativeUiState)
              if (result.responder) {
                setAssignedResponder(result.responder)
              }
              clearEmergencyCache()
              setRehydrationOutcome(authoritativeUiState === 'CANCELLED' ? 'cancelled' : 'resolved')
              setIsRehydrating(false)
              return
            }

            // Server is authoritative: update live incident, responder, and state
            setIncidentId(inc.id)
            setLiveIncident(inc)
            setCurrentState(authoritativeUiState)
            const nowIso = new Date().toISOString()
            setLastSyncedAt(nowIso)
            setConnectivityStatus('CONNECTED')
            setRehydrationOutcome('rehydrated')

            if (inc.latitude && inc.longitude) {
              setUserLocation(
                createLocationModel({
                  latitude: inc.latitude,
                  longitude: inc.longitude,
                  coordinates: formatCoordinates(inc.latitude, inc.longitude),
                  source: 'INCIDENT',
                  permission: 'GRANTED',
                  status: 'ACTIVE',
                  address: inc.location_name || 'Incident Scene',
                })
              )
            }

            if (result.responder) {
              setAssignedResponder(result.responder)
              saveEmergencyCache(inc, result.responder)
            } else if (['ASSIGNED', 'EN_ROUTE', 'NEARBY', 'ON_SCENE'].includes(inc.status)) {
              // Reconcile assignments & assigned responder if not attached in primary payload
              const [assignRes, respRes] = await Promise.all([
                fetchIncidentAssignments(inc.id),
                fetchResponders(),
              ])
              if (assignRes.success && assignRes.data?.length > 0 && respRes.success) {
                const activeAssign =
                  assignRes.data.find((a) =>
                    ['ASSIGNED', 'EN_ROUTE', 'NEARBY', 'ON_SCENE'].includes(a.status)
                  ) || assignRes.data[0]
                if (activeAssign) {
                  const matchedResp = respRes.data.find((r) => r.id === activeAssign.responder_id)
                  if (matchedResp) {
                    setAssignedResponder(matchedResp)
                    saveEmergencyCache(inc, matchedResp)
                    setIsRehydrating(false)
                    return
                  }
                }
              }
              saveEmergencyCache(inc, assignedResponderRef.current)
            } else {
              setAssignedResponder(null)
              saveEmergencyCache(inc, null)
            }

            setIsRehydrating(false)
          } else {
            // Server reports NO active incident
            clearEmergencyCache()
            setLiveIncident(null)
            setAssignedResponder(null)
            setIncidentId(null)
            setRehydrationOutcome('no_active_emergency')
            setIsRehydrating(false)
          }
        } else {
          // Failure handling: check if offline or 404
          if (result.isOffline) {
            setConnectivityStatus('OFFLINE')
            if (cachedRecoveryHint) {
              setRehydrationOutcome('offline_unconfirmed')
            } else {
              setRehydrationOutcome('no_active_emergency')
            }
          } else if (result.error?.status === 404) {
            console.warn(
              `[Citizen Hydration] Incident #${targetId || effectiveIncidentId} not found on server. Clearing cache.`
            )
            clearEmergencyCache()
            setLiveIncident(null)
            setAssignedResponder(null)
            setIncidentId(null)
            setRehydrationOutcome('no_active_emergency')
          } else {
            if (!isSilentBackground) {
              setConnectivityStatus('OFFLINE')
              console.warn(
                '[Citizen Hydration] Server unreachable during rehydration. Retaining last-known cache.'
              )
            }
            if (cachedRecoveryHint) {
              setRehydrationOutcome('offline_unconfirmed')
            } else {
              setRehydrationOutcome('no_active_emergency')
            }
          }
          setIsRehydrating(false)
        }
      } catch (err) {
        if (!isSilentBackground) {
          setConnectivityStatus('OFFLINE')
          console.warn('[Citizen Hydration] Network error during rehydration:', err.message)
        }
        if (cachedRecoveryHint) {
          setRehydrationOutcome('offline_unconfirmed')
        } else {
          setRehydrationOutcome('no_active_emergency')
        }
        setIsRehydrating(false)
      }
    },
    [cachedRecoveryHint, effectiveIncidentId]
  )

  // -------------------------------------------------------------------------
  // 3. Initial Load, Realtime Socket Subscription & Cross-Tab Coordination
  // -------------------------------------------------------------------------
  useEffect(() => {
    // Cross-tab synchronization listener
    const unsubscribeBroadcast = subscribeEmergencyBroadcast((message) => {
      if (!message?.type) return

      if (
        message.type === EMERGENCY_BROADCAST_EVENTS.STATE_CHANGED ||
        message.type === EMERGENCY_BROADCAST_EVENTS.EMERGENCY_CANCELLED ||
        message.type === EMERGENCY_BROADCAST_EVENTS.EMERGENCY_RESOLVED ||
        message.type === EMERGENCY_BROADCAST_EVENTS.CACHE_PURGED
      ) {
        rehydrateEmergency(message.payload?.incidentId || effectiveIncidentId, true)
      }
    })

    return () => {
      unsubscribeBroadcast()
    }
  }, [effectiveIncidentId, rehydrateEmergency])

  // 3. Initial Authoritative State Sync (Runs on mount & when effectiveIncidentId changes)
  useEffect(() => {
    let isMounted = true

    const syncAuthoritativeState = async () => {
      if (isMounted) {
        await rehydrateEmergency(effectiveIncidentId)
      }
    }
    syncAuthoritativeState()

    return () => {
      isMounted = false
    }
  }, [effectiveIncidentId, rehydrateEmergency])

  // 4. Realtime Socket Subscription & Incident Room Management
  useEffect(() => {
    if (!effectiveIncidentId) return

    let isMounted = true

    // Join the incident-specific Socket.IO room
    const roomName = `incident:${effectiveIncidentId}`
    joinRoom(roomName)

    const isDuplicateEvent = (evtKey) => {
      if (!evtKey) return false
      if (processedEventsRef.current.has(evtKey)) {
        return true
      }
      processedEventsRef.current.add(evtKey)
      if (processedEventsRef.current.size > 300) {
        const firstEntry = processedEventsRef.current.values().next().value
        processedEventsRef.current.delete(firstEntry)
      }
      return false
    }

    // Realtime Handlers with Out-of-Order Packet Guards & Duplicate Rejection
    const handleIncidentEvent = (payload) => {
      if (!isMounted || (payload.incident_id || payload.id) !== effectiveIncidentId) return
      const { status, updatedAt } = incidentStateFromEvent(payload)
      if (!status) return

      const eventKey = `${effectiveIncidentId}_${payload.assignment_id || 'status'}_${status}_${updatedAt || ''}`
      if (isDuplicateEvent(eventKey)) return

      // Protect against out-of-order packets and lock terminal state
      const isCurrent = shouldAcceptStatusUpdate(currentStateRef.current, status, {
        currentUpdatedAt: liveIncidentRef.current?.updated_at,
        incomingUpdatedAt: updatedAt,
      })
      if (!isCurrent) {
        console.warn(`[Citizen Realtime] Ignored stale/out-of-order packet: ${status}`)
        return
      }

      const incomingUiState = normalizeToUiState(status)
      const isClosed = isTerminalState(incomingUiState)
      let responder = assignedResponderRef.current
      if (hasUnitAssigned(status)) responder = payload.responder || responder
      else if (!isClosed) responder = null // The unit was released and dispatch is finding another

      setAssignedResponder(responder)
      setCurrentState(incomingUiState)
      const updatedInc =
        payload.incident ||
        (liveIncidentRef.current
          ? {
              ...liveIncidentRef.current,
              status,
              updated_at: updatedAt || liveIncidentRef.current.updated_at,
            }
          : null)
      setLiveIncident(updatedInc)
      setLastSyncedAt(new Date().toISOString())

      if (isClosed) {
        clearEmergencyCache()
      } else if (updatedInc) {
        saveEmergencyCache(updatedInc, responder)
      }

      broadcastEmergencyEvent(EMERGENCY_BROADCAST_EVENTS.STATE_CHANGED, {
        incidentId: effectiveIncidentId,
        status,
      })
      rehydrateEmergency(effectiveIncidentId, true) // Brings the times of the steps
    }

    const handleResponderLocation = (payload) => {
      if (!isMounted) return
      if (
        payload.assigned_incident_id === effectiveIncidentId ||
        assignedResponderRef.current?.id === payload.id
      ) {
        const eventKey = `resp_loc_${payload.id}_${payload.latitude}_${payload.longitude}_${payload.updated_at || ''}`
        if (isDuplicateEvent(eventKey)) return

        setAssignedResponder((prev) => {
          const next = prev ? { ...prev, ...payload } : payload
          if (liveIncidentRef.current) {
            saveEmergencyCache(liveIncidentRef.current, next)
          }
          return next
        })
      }
    }

    const handleResponderStatus = (payload) => {
      if (!isMounted) return
      if (
        payload.assigned_incident_id === effectiveIncidentId ||
        assignedResponderRef.current?.id === payload.id
      ) {
        const eventKey = `resp_status_${payload.id}_${payload.status}_${payload.updated_at || ''}`
        if (isDuplicateEvent(eventKey)) return

        setAssignedResponder((prev) => (prev ? { ...prev, ...payload } : payload))
      }
    }

    // Subscribe to canonical realtime events
    const unsub1 = subscribeToEvent('incident.response_state_changed', handleIncidentEvent)
    const unsub2 = subscribeToEvent('assignment.created', handleIncidentEvent)
    const unsub3 = subscribeToEvent('assignment.status_changed', handleIncidentEvent)
    const unsub4 = subscribeToEvent('responder.location_updated', handleResponderLocation)
    const unsub5 = subscribeToEvent('responder.status_changed', handleResponderStatus)

    // Reconnection health listener: Automatically re-sync authoritative state from backend
    const unsubscribeConn = onSocketStatusChange((status) => {
      if (isMounted) {
        setConnectivityStatus(status)
        if (status === 'CONNECTED') {
          if (
            prevConnStatusRef.current === 'RECONNECTING' ||
            prevConnStatusRef.current === 'OFFLINE' ||
            prevConnStatusRef.current === 'DISCONNECTED'
          ) {
            setReconnectRestoredNotice(true)
            if (reconnectNoticeTimerRef.current) {
              clearTimeout(reconnectNoticeTimerRef.current)
            }
            reconnectNoticeTimerRef.current = setTimeout(() => {
              if (isMounted) setReconnectRestoredNotice(false)
            }, 4000)
          }
          rehydrateEmergency(effectiveIncidentId, true)
        }
        prevConnStatusRef.current = status
      }
    })

    return () => {
      isMounted = false
      leaveRoom(roomName)
      unsub1()
      unsub2()
      unsub3()
      unsub4()
      unsub5()
      unsubscribeConn()
      if (reconnectNoticeTimerRef.current) {
        clearTimeout(reconnectNoticeTimerRef.current)
      }
    }
  }, [effectiveIncidentId, rehydrateEmergency])

  // -------------------------------------------------------------------------
  // 4. App Resume / Visibility Listener (re-validates without blind reloads)
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!effectiveIncidentId) return

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const cache = loadEmergencyCache()
        if (isCacheStale(cache, 15)) {
          console.log(
            '[Citizen Resume] App foregrounded & cache stale. Rehydrating from server truth...'
          )
          rehydrateEmergency(effectiveIncidentId, true)
        }
      }
    }

    const handleOnline = () => {
      console.log('[Citizen Network] Browser back online. Rehydrating emergency state...')
      setConnectivityStatus('CONNECTED')
      rehydrateEmergency(effectiveIncidentId)
    }

    const handleOffline = () => {
      setConnectivityStatus('OFFLINE')
    }

    const handleStorageChange = (e) => {
      if (e.key === EMERGENCY_CACHE_KEY) {
        if (!e.newValue) {
          // Cache cleared in another tab (e.g., incident resolved or cancelled)
          rehydrateEmergency(effectiveIncidentId, true)
        } else {
          try {
            const parsed = JSON.parse(e.newValue)
            if (parsed.incidentId && parsed.incidentId === effectiveIncidentId) {
              rehydrateEmergency(effectiveIncidentId, true)
            }
          } catch {
            // Ignore parse error
          }
        }
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('storage', handleStorageChange)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('storage', handleStorageChange)
    }
  }, [effectiveIncidentId, rehydrateEmergency])

  // -------------------------------------------------------------------------
  // 5. Emergency Mode Geolocation Watcher
  // -------------------------------------------------------------------------
  const openIncidentId = liveIncident?.id || null
  const isSos = liveIncident?.is_sos !== false
  useEffect(() => {
    // GPS runs only while an SOS is open, never for an ordinary report or just because this page is
    if (!openIncidentId || !isSos || isTerminalState(currentState)) {
      if (stopLocationWatchRef.current) {
        stopLocationWatchRef.current()
        stopLocationWatchRef.current = null
      }
      return
    }

    stopLocationWatchRef.current = watchEmergencyLocation(
      (locModel) => {
        setUserLocation(locModel)
      },
      (err) => console.warn('[Citizen SOS] No GPS position:', err.message)
    )

    return () => {
      if (stopLocationWatchRef.current) {
        stopLocationWatchRef.current()
        stopLocationWatchRef.current = null
      }
    }
  }, [currentState, openIncidentId, isSos])

  // -------------------------------------------------------------------------
  // 6. Cancel
  // -------------------------------------------------------------------------
  const cancelEmergency = useCallback(async () => {
    if (!validateTransition(currentState, EMERGENCY_STATE.CANCELLED)) {
      return { success: false, error: { message: 'This SOS is already closed.' } }
    }
    const result = await updateIncidentStatus(openIncidentId, 'CANCELLED', 'citizen')
    if (!result.success) {
      await rehydrateEmergency(openIncidentId, true)
      return result
    }
    setCurrentState(EMERGENCY_STATE.CANCELLED)
    clearEmergencyCache()
    broadcastEmergencyEvent(EMERGENCY_BROADCAST_EVENTS.EMERGENCY_CANCELLED, {
      incidentId: openIncidentId,
    })
    return result
  }, [currentState, openIncidentId, rehydrateEmergency])

  return {
    currentState,
    incident: liveIncident,
    responder: assignedResponder,
    userLocation,
    emergencyContacts,
    connectivityStatus,
    isRehydrating,
    rehydrationOutcome,
    reconnectRestoredNotice,
    lastSyncedAt,
    cancelEmergency,
    rehydrateEmergency,
  }
}
