import { useCallback, useEffect, useState } from 'react'
import { useLocation } from '../../../hooks/useLocation'
import { describeArea } from '../../../lib/areaSafety'
import { loadCitizenLocationContext } from '../../../services/locationIntelligenceService'

const NONE = []

/** The risk where the citizen is, and the open shelters around. Nothing is asked without a place. */
export const useAreaStatus = () => {
  const { location } = useLocation()
  const [result, setResult] = useState({ key: null, context: null })
  const key = location.latitude == null ? null : `${location.latitude},${location.longitude}`

  const load = useCallback(
    async (force = false) => {
      const context = await loadCitizenLocationContext({ location, force })
      setResult({ key, context })
    },
    // The position is all that matters here, not every new accuracy reading
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]
  )

  useEffect(() => {
    if (!key) return
    let isCurrent = true
    loadCitizenLocationContext({ location }).then((context) => {
      if (isCurrent) setResult({ key, context })
    })
    return () => {
      isCurrent = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const context = result.key === key ? result.context : null
  const status = context?.safetyStatus
  return {
    hasLocation: Boolean(key),
    isLoading: Boolean(key) && !context,
    area: describeArea(key ? status?.level : 'LOCATION_REQUIRED', context?.activeAdvisory),
    isChecked: Boolean(status) && status.level !== 'NO_DATA',
    checkedAt: status?.evaluatedAt || null,
    shelter: context?.nearestShelter || null,
    shelters: context?.shelters || NONE,
    reload: () => load(true),
  }
}
