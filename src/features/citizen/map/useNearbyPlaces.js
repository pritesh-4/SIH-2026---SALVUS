import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from '../../../hooks/useLocation'
import { fetchHazards, fetchPlaceRoute } from '../../../services/api'
import { hasMovedSignificantly, loadNearbyPlaces } from '../../../services/placesService'
import { fetchRoute } from '../../../services/routingService'

const RADIUS_M = 10000
const HAZARD_KM = 15
const EMPTY = { places: [], hazards: [], silent: [] }

/** Hospitals, shelters and other help within 10 km, the hazards around, and the way to a place. */
export const useNearbyPlaces = () => {
  const { location } = useLocation()
  const { latitude, longitude } = location
  const [data, setData] = useState(EMPTY)
  const [status, setStatus] = useState('idle') // idle, loading, ready, stale, failed
  const [route, setRoute] = useState(null)
  const [routeStatus, setRouteStatus] = useState('idle') // idle, loading, failed
  const loadedForRef = useRef(null)
  const requestRef = useRef(0) // Only the newest answer counts

  const load = useCallback(async () => {
    if (latitude == null) return
    const request = ++requestRef.current
    loadedForRef.current = { latitude, longitude }
    setStatus((current) => (current === 'idle' || current === 'failed' ? 'loading' : current))
    const [places, hazards] = await Promise.all([
      loadNearbyPlaces({ latitude, longitude, radius: RADIUS_M, includeVerified: true }),
      fetchHazards(latitude, longitude, HAZARD_KM),
    ])
    if (request !== requestRef.current) return
    if (!places.success) {
      loadedForRef.current = null
      setStatus((current) => (current === 'loading' ? 'failed' : 'stale'))
      return
    }
    setData({
      places: places.data,
      hazards: hazards.data,
      // Categories nobody answered for, so an empty list is not read as "none here"
      silent: Object.entries(places.categoryStatuses)
        .filter(([, report]) => report?.status === 'UNAVAILABLE')
        .map(([category]) => category.toLowerCase()),
    })
    setStatus('ready')
  }, [latitude, longitude])

  useEffect(() => {
    if (!hasMovedSignificantly(loadedForRef.current, { latitude, longitude })) return
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [latitude, longitude, load])

  const showRoute = useCallback(
    async (place) => {
      if (latitude == null) return
      setRouteStatus('loading')
      const direct = await fetchPlaceRoute({
        placeId: place.id,
        originLat: latitude,
        originLon: longitude,
        profile: 'walking',
      })
      const result = direct.data
        ? direct
        : await fetchRoute(latitude, longitude, place.latitude, place.longitude, 'walking')
      setRouteStatus(result.data ? 'idle' : 'failed')
      setRoute(result.data ? { ...result.data, placeId: place.id, label: place.id } : null)
    },
    [latitude, longitude]
  )

  return {
    ...data,
    status,
    reload: load,
    route,
    routeStatus,
    showRoute,
    clearRoute: () => {
      setRoute(null)
      setRouteStatus('idle')
    },
  }
}
