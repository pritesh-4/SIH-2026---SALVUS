import { useState } from 'react'
import { normalizeAlert } from '../../../lib/alertNormalization'
import { fetchHazards } from '../../../services/api'
import { groupByState } from './groupByState'

/** Alerts for the rest of the country. Loaded only when asked: there can be hundreds. */
export const useAlertsElsewhere = ({ nearIds, isDemoMode }) => {
  const [status, setStatus] = useState('closed') // closed, loading, ready, failed
  const [alerts, setAlerts] = useState([])

  const load = async () => {
    setStatus('loading')
    const result = await fetchHazards(null, null, null, isDemoMode)
    setAlerts(result.data.map((hazard) => normalizeAlert(hazard)))
    setStatus(result.success ? 'ready' : 'failed')
  }

  return { status, load, groups: groupByState(alerts, nearIds) }
}
