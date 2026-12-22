const INDIA = [
  [8, 69],
  [34, 96],
]
const NEAREST = 5

/** What the citizen's overview map frames: them and what is around, or the whole country. */
export const areaFrame = (location, around = []) => {
  if (location?.latitude == null) return { fitPoints: INDIA, fitSignal: 'india' }
  return {
    fitPoints: [location, ...around.slice(0, NEAREST)].map((p) => [p.latitude, p.longitude]),
    fitSignal: `${location.latitude},${location.longitude},${around.length > 0}`,
  }
}

/** Alerts as the map wants its hazards: each once, and only those with a point. */
export const alertsForMap = (alerts) =>
  [...new Map(alerts.map((alert) => [alert.id, alert])).values()]
    .filter((alert) => alert.latitude != null && alert.longitude != null)
    .map((alert) => ({ ...alert, affected_radius_km: alert.radiusKm }))
