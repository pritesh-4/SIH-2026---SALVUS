import { useEffect, useState } from 'react'
import { reverseGeocode } from '../../services/api'

/** A name for a position, like "Bowbazar, Kolkata", or its coordinates while there is none. */
export const useAreaName = (location) => {
  const [found, setFound] = useState({ key: null, name: null })
  const { latitude, longitude, landmarkName } = location
  const key = latitude == null || landmarkName ? null : `${latitude},${longitude}`

  useEffect(() => {
    if (!key) return
    let isCurrent = true
    reverseGeocode(...key.split(',').map(Number)).then(({ area_name: name }) => {
      if (isCurrent) setFound({ key, name })
    })
    return () => {
      isCurrent = false
    }
  }, [key])

  if (landmarkName) return landmarkName
  if (!key) return null
  return (found.key === key && found.name) || location.coordinates
}
