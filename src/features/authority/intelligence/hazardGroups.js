import { calculateDistanceKm } from '../incidents/incidentUtils.js'

const NEAR_KM = 100
const RANK = { CRITICAL: 0, WARNING: 1 }
const bySeverity = (a, b) => (RANK[a.severity] ?? 2) - (RANK[b.severity] ?? 2)

/**
 * The feeds cover the whole country. Warnings that reach the district's own units and shelters,
 * or are within 100 km of one, come first. A warning without a position counts as near, so it is
 * never hidden. With no units or shelters yet, nothing can be told apart and all are near.
 */
export const groupHazards = (hazards, places) => {
  const isNear = (hazard) => {
    const distances = places
      .map((place) =>
        calculateDistanceKm(hazard.latitude, hazard.longitude, place.latitude, place.longitude)
      )
      .filter((km) => km !== null)
    if (!distances.length) return true
    return Math.min(...distances) <= Math.max(NEAR_KM, hazard.affected_radius_km || 0)
  }
  const sorted = [...hazards].sort(bySeverity)
  return { near: sorted.filter(isNear), elsewhere: sorted.filter((hazard) => !isNear(hazard)) }
}
