import { useCallback, useState } from 'react'
import { normalizeAlert } from '../../../lib/alertNormalization'
import { fetchHazards } from '../../../services/api'
import { groupByState } from './groupByState'

/** Alerts for the rest of the country, loaded with `load`. */
export const useAlertsElsewhere = ({ nearIds, isDemoMode }) => {
  const [status, setStatus] = useState('closed') // closed, loading, ready, failed
  const [alerts, setAlerts] = useState([])

  const load = useCallback(async () => {
    setStatus('loading')
    const result = await fetchHazards(null, null, null, isDemoMode)
    setAlerts(result.data.map((hazard) => normalizeAlert(hazard)))
    setStatus(result.success ? 'ready' : 'failed')
  }, [isDemoMode])

  return { status, load, alerts, groups: groupByState(alerts, nearIds) }
}
