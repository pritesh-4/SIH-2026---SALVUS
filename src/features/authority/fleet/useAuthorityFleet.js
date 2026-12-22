import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  fetchResponders,
  updateResponderStatus as apiUpdateResponderStatus,
  advanceResponderLifecycle as apiAdvanceResponderLifecycle,
  createResponder,
  updateResponder,
} from '../../../services/api'
import { authorityData } from '../../../data/authority/authorityMock'
import { subscribeToEvent } from '../../../lib/realtime/socket'
import { isDemoModeActive } from '../incidents/useAuthorityIncidents'

export const useAuthorityFleet = ({ selectedIncident = null, onIncidentRefetch = null } = {}) => {
  const [liveResponders, setLiveResponders] = useState([])
  const [isLoadingFleet, setIsLoadingFleet] = useState(true)
  const [fleetDataMode, setFleetDataMode] = useState(() =>
    isDemoModeActive() ? 'SIMULATED' : 'LIVE'
  )
  const [lastSynchronizedAt, setLastSynchronizedAt] = useState(null)

  /** Take over the server's copy of a unit, known or new */
  const putUnit = useCallback(
    (unit) =>
      setLiveResponders((prev) =>
        prev.some((r) => r.id === unit.id)
          ? prev.map((r) => (r.id === unit.id ? { ...r, ...unit } : r))
          : [...prev, unit]
      ),
    []
  )

  // ---------------------------------------------------------------------------
  // 1. Initial Load & Refresh (Enforce Server Truth)
  // ---------------------------------------------------------------------------
  const loadFleet = useCallback(async () => {
    setIsLoadingFleet(true)
    const isDemo = isDemoModeActive()
    const result = await fetchResponders()
    if (result.success && Array.isArray(result.data)) {
      setLiveResponders(result.data)
      setFleetDataMode(isDemo ? 'SIMULATED' : 'LIVE')
      setLastSynchronizedAt(new Date().toISOString())
    } else if (isDemo) {
      setLiveResponders(authorityData.responders || [])
      setFleetDataMode('SIMULATED')
      setLastSynchronizedAt(new Date().toISOString())
    } else {
      setFleetDataMode((prevMode) => (prevMode === 'LIVE' ? 'STALE' : 'UNAVAILABLE'))
    }
    setIsLoadingFleet(false)
  }, [])

  const onIncidentRefetchRef = useRef(onIncidentRefetch)
  useEffect(() => {
    onIncidentRefetchRef.current = onIncidentRefetch
  }, [onIncidentRefetch])

  useEffect(() => {
    let isMounted = true

    const init = async () => {
      await loadFleet()
    }
    if (isMounted) {
      init()
    }

    const handleResponderLocation = (updatedResp) => {
      setLiveResponders((prev) =>
        prev.map((r) => (r.id === updatedResp.id ? { ...r, ...updatedResp } : r))
      )
    }

    const handleAssignment = (payload) => {
      if (payload.responder) {
        setLiveResponders((prev) =>
          prev.map((r) => (r.id === payload.responder.id ? { ...r, ...payload.responder } : r))
        )
      }
      if (onIncidentRefetchRef.current) {
        onIncidentRefetchRef.current(true)
      }
    }

    const unsub1 = subscribeToEvent('responder.status_changed', putUnit)
    const unsub2 = subscribeToEvent('responder.location_updated', handleResponderLocation)
    const unsub3 = subscribeToEvent('assignment.created', handleAssignment)
    const unsub4 = subscribeToEvent('assignment.status_changed', handleAssignment)

    return () => {
      isMounted = false
      unsub1()
      unsub2()
      unsub3()
      unsub4()
    }
  }, [loadFleet, putUnit])

  // ---------------------------------------------------------------------------
  // 2. Computed Values
  // ---------------------------------------------------------------------------
  const responderMapPoints = useMemo(() => {
    return liveResponders
      .filter(
        (r) =>
          typeof r.latitude === 'number' &&
          typeof r.longitude === 'number' &&
          !isNaN(r.latitude) &&
          !isNaN(r.longitude)
      )
      .map((r) => ({
        id: r.id,
        name: `${r.unit_name || r.unitName || 'Unit'} (${r.team_lead || r.lead || 'Team'})`,
        vessel: r.vehicle_type || r.vehicle || null,
        capability: r.capability,
        status: r.status,
        lat: r.latitude,
        lng: r.longitude,
        locationAvailable: true,
      }))
  }, [liveResponders])

  const currentlyAssignedResponder = useMemo(() => {
    if (!selectedIncident) return null
    return liveResponders.find((r) => r.assigned_incident_id === selectedIncident.id) || null
  }, [selectedIncident, liveResponders])

  // ---------------------------------------------------------------------------
  // 3. Actions
  // ---------------------------------------------------------------------------
  const keep = useCallback(
    async (request) => {
      const result = await request
      if (result.success && result.data) putUnit(result.data)
      return result
    },
    [putUnit]
  )

  const updateStatus = useCallback(
    async (unitId, status) => {
      const result = await keep(apiUpdateResponderStatus(unitId, status))
      if (!result.success) await loadFleet()
      return result
    },
    [keep, loadFleet]
  )

  const advanceLifecycle = useCallback(
    (unitId, targetStatus, actor = 'authority') =>
      keep(apiAdvanceResponderLifecycle(unitId, targetStatus, actor)),
    [keep]
  )

  const addUnit = useCallback((unit) => keep(createResponder(unit)), [keep])
  const editUnit = useCallback((id, changes) => keep(updateResponder(id, changes)), [keep])

  return {
    liveResponders,
    isLoadingFleet,
    fleetDataMode,
    lastSynchronizedAt,
    responderMapPoints,
    currentlyAssignedResponder,
    updateStatus,
    advanceLifecycle,
    addUnit,
    editUnit,
    loadFleet,
  }
}

export default useAuthorityFleet
