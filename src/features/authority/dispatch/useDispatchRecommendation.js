import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { fetchResponderCandidates } from '../../../services/api'
import { fetchRoute, haversineDistance } from '../../../services/routingService'
import { getNextStep } from '../incidents/incidentUtils'

const MOVEMENT_THRESHOLD_METERS = 200 // Less movement than this does not change the ranking
const RECALC_DEBOUNCE_MS = 4000

const hasPosition = (item) => Number.isFinite(item?.latitude) && Number.isFinite(item?.longitude)

/** Road route from a unit to an incident, or a straight-line estimate when there is none */
const buildRoute = async (unit, incident) => {
  if (!hasPosition(unit) || !hasPosition(incident)) return null
  const base = { incidentId: incident.id, responderId: unit.id }

  const profile = unit.capability === 'FLOOD_BOAT' ? 'boat' : 'driving'
  const result = await fetchRoute(
    unit.latitude,
    unit.longitude,
    incident.latitude,
    incident.longitude,
    profile
  )
  if (result.success && result.data) {
    return {
      ...base,
      coordinates: result.data.coordinates || result.data.geometry || [],
      distanceKm: result.data.distance_km,
      etaFormatted: result.data.eta_formatted,
      isFallback: result.data.is_fallback,
    }
  }

  const straightLineKm = haversineDistance(
    unit.latitude,
    unit.longitude,
    incident.latitude,
    incident.longitude
  )
  return {
    ...base,
    coordinates: [
      [unit.latitude, unit.longitude],
      [incident.latitude, incident.longitude],
    ],
    distanceKm: unit.distance_km ?? Math.round(straightLineKm * 10) / 10,
    etaFormatted: unit.eta_formatted ?? null,
    isFallback: true,
  }
}

/** Set when a free unit would now reach an incident clearly sooner than the one on its way */
const findFasterUnit = (assigned, top, incident) => {
  if (!assigned || !top || top.id === assigned.id) return null
  if (assigned.status === 'OFFLINE') {
    return {
      newCandidate: top,
      reason: `${assigned.unit_name} is offline. ${top.unit_name} can take over.`,
    }
  }
  if (!hasPosition(assigned) || !hasPosition(incident)) return null
  const speedKmh = assigned.capability === 'FLOOD_BOAT' ? 30 : 40
  const assignedKm = haversineDistance(
    assigned.latitude,
    assigned.longitude,
    incident.latitude,
    incident.longitude
  )
  const minutesSaved = Math.round((assignedKm / speedKmh) * 60 - (top.eta_minutes || 5))
  if (minutesSaved < 2) return null
  return {
    newCandidate: top,
    reason: `${top.unit_name} could be there about ${minutesSaved} min sooner.`,
  }
}

/**
 * Ranked units and the route for the open incident.
 *
 * Results are stored with the incident they belong to, so a late answer can never show up
 * under another incident. Nothing is loaded until a person has verified the report.
 */
export const useDispatchRecommendation = ({
  selectedIncident = null,
  liveResponders = [],
  currentlyAssignedResponder = null,
} = {}) => {
  const [candidates, setCandidates] = useState({ incidentId: null, list: [], error: null })
  const [route, setRoute] = useState(null)
  const [shift, setShift] = useState(null)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const requestIdRef = useRef(0)
  const routeKeyRef = useRef(null)
  const incidentKeyRef = useRef(null)
  const evaluatedUnitsRef = useRef(new Map())
  const evaluatedAtRef = useRef(0)

  const step = selectedIncident ? getNextStep(selectedIncident.status) : 'closed'
  const incidentId = ['send', 'track', 'resolve'].includes(step) ? selectedIncident.id : null

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current
    const result = await fetchResponderCandidates(selectedIncident.id)
    // Only the newest request may write. A re-render alone does not make an answer old
    if (requestId !== requestIdRef.current) return

    const list = result.data || []
    setCandidates({
      incidentId: selectedIncident.id,
      list,
      error: result.success ? null : result.error?.message || 'Units could not be loaded.',
    })

    const top = list.find((c) => c.is_recommended) || list[0] || null
    const faster = findFasterUnit(currentlyAssignedResponder, top, selectedIncident)
    setShift(faster && { ...faster, incidentId: selectedIncident.id })

    const target = currentlyAssignedResponder || top
    if (!target) return
    const routeKey = [
      selectedIncident.id,
      target.id,
      target.latitude,
      target.longitude,
      selectedIncident.latitude,
      selectedIncident.longitude,
    ].join('_')
    if (routeKeyRef.current === routeKey) return
    const nextRoute = await buildRoute(target, selectedIncident)
    if (requestId !== requestIdRef.current) return
    routeKeyRef.current = routeKey
    setRoute(nextRoute)
  }, [selectedIncident, currentlyAssignedResponder])

  useEffect(() => {
    if (!incidentId) {
      requestIdRef.current += 1
      incidentKeyRef.current = null
      routeKeyRef.current = null
      return
    }

    const incidentKey = [
      incidentId,
      selectedIncident.status,
      selectedIncident.severity,
      selectedIncident.type,
      currentlyAssignedResponder?.id,
    ].join('_')

    const units = new Map(liveResponders.filter(hasPosition).map((unit) => [unit.id, unit]))
    const hasUnitChanged = [...units.values()].some((unit) => {
      const before = evaluatedUnitsRef.current.get(unit.id)
      if (!before || before.status !== unit.status) return true
      const movedKm = haversineDistance(
        before.latitude,
        before.longitude,
        unit.latitude,
        unit.longitude
      )
      return movedKm * 1000 >= MOVEMENT_THRESHOLD_METERS
    })

    const now = Date.now()
    const isDue = now - evaluatedAtRef.current >= RECALC_DEBOUNCE_MS
    if (incidentKeyRef.current === incidentKey && !(hasUnitChanged && isDue)) return

    incidentKeyRef.current = incidentKey
    evaluatedAtRef.current = now
    evaluatedUnitsRef.current = units
    load()
  }, [incidentId, selectedIncident, liveResponders, currentlyAssignedResponder, load])

  const isCurrent = Boolean(incidentId) && candidates.incidentId === incidentId
  const candidateList = useMemo(() => (isCurrent ? candidates.list : []), [isCurrent, candidates])

  const previewUnit = useCallback(
    async (unit) => {
      if (!selectedIncident) return
      const requestId = ++requestIdRef.current
      const nextRoute = await buildRoute(unit, selectedIncident)
      if (requestId !== requestIdRef.current) return
      routeKeyRef.current = null
      setRoute(nextRoute)
    },
    [selectedIncident]
  )

  const refreshCandidates = useCallback(async () => {
    if (!incidentId) return
    setIsRefreshing(true)
    await load()
    setIsRefreshing(false)
  }, [incidentId, load])

  return {
    candidateList,
    candidatesError: isCurrent ? candidates.error : null,
    isLoadingCandidates: Boolean(incidentId) && (!isCurrent || isRefreshing),
    activeRoute: incidentId && route?.incidentId === incidentId ? route : null,
    recommendationShift: incidentId && shift?.incidentId === incidentId ? shift : null,
    dismissRecommendationShift: useCallback(() => setShift(null), []),
    previewUnit,
    refreshCandidates,
  }
}

export default useDispatchRecommendation
