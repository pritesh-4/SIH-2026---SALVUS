import { useCallback, useEffect, useState } from 'react'
import { reverseGeocode } from '../../../services/api'

const LOOKUP_GAP_MS = 1100 // OpenStreetMap allows one lookup per second

const keyOf = (incident) =>
  incident?.latitude != null && incident?.longitude != null
    ? `${incident.latitude.toFixed(3)},${incident.longitude.toFixed(3)}`
    : null

/**
 * Turns the coordinates of reports into names like "Bowbazar, Kolkata", in the given order.
 * shortcut: about 50 names a minute, store the name with the incident when lists get longer.
 *
 * @returns {(incident: Object) => string|null} The name, or null while it is not known
 */
export const usePlaceNames = (incidents) => {
  const [names, setNames] = useState({})
  const next = incidents.find((incident) => keyOf(incident) && !(keyOf(incident) in names))
  const nextKey = keyOf(next)

  useEffect(() => {
    if (!nextKey) return
    let isCurrent = true
    const [latitude, longitude] = nextKey.split(',').map(Number)
    const timer = setTimeout(
      async () => {
        const { area_name: name } = await reverseGeocode(latitude, longitude)
        // A failed lookup answers with the coordinates. Those are not a name
        const isName = name && !name.includes('°')
        if (isCurrent) setNames((known) => ({ ...known, [nextKey]: isName ? name : null }))
      },
      Object.keys(names).length ? LOOKUP_GAP_MS : 0
    )
    return () => {
      isCurrent = false
      clearTimeout(timer)
    }
  }, [nextKey, names])

  return useCallback((incident) => names[keyOf(incident)] || null, [names])
}
