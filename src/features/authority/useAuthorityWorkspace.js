import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { notify } from '../../lib/notifications'
import { simulateConnectionDrop } from '../../lib/realtime/socket'
import { createIncident, fetchDemoMode } from '../../services/api'
import { describeDataStatus } from './dataStatus'
import { useAuthorityFleet } from './fleet/useAuthorityFleet'
import { groupIncidents } from './incidents/incidentUtils'
import { usePlaceNames } from './incidents/usePlaceNames'
import { useAuthorityIncidents } from './incidents/useAuthorityIncidents'
import { useSituationIntelligence } from './intelligence/useSituationIntelligence'
import { useAuthorityShelters } from './shelters/useAuthorityShelters'

// A fixed place in the demo district. The dispatcher's own GPS is never read for a test
const TEST_SOS = {
  type: 'flood',
  severity: 'CRITICAL',
  description: '[SIMULATION] Test SOS: water rising in a ground-floor home.',
  reporter_name: 'Practice caller',
  latitude: 22.5755,
  longitude: 88.3702,
  affected_count: 4,
  is_sos: true,
}

/**
 * The live data behind every authority screen. The layout owns it, so switching screens
 * neither reloads anything nor drops a live update. Pages read it with useOutletContext().
 */
export const useAuthorityWorkspace = () => {
  const [searchParams] = useSearchParams()
  const incidents = useAuthorityIncidents({ selectedId: searchParams.get('incident') })
  const { selectedIncident } = incidents
  const fleet = useAuthorityFleet({ selectedIncident, onIncidentRefetch: incidents.refetch })
  const shelters = useAuthorityShelters({ selectedIncident })
  const situation = useSituationIntelligence()

  const [isServerDemo, setIsServerDemo] = useState(null) // null: not known yet
  useEffect(() => {
    fetchDemoMode().then(setIsServerDemo)
  }, [])

  const groups = useMemo(() => groupIncidents(incidents.incidents), [incidents.incidents])

  const placeOf = usePlaceNames(
    useMemo(
      () => [
        ...(selectedIncident ? [selectedIncident] : []),
        ...groups.needsAction,
        ...groups.inProgress,
      ],
      [selectedIncident, groups]
    )
  )

  const { refetch, toggleDemoMode, resetDemoState } = incidents
  const { loadFleet } = fleet
  const { loadShelters } = shelters
  const { loadSituationIntelligence } = situation

  const refreshAll = useCallback(
    () => Promise.all([refetch(), loadFleet(), loadShelters(), loadSituationIntelligence()]),
    [refetch, loadFleet, loadShelters, loadSituationIntelligence]
  )

  const isDemoMode = incidents.dataMode === 'SIMULATED'
  const [isDemoBusy, setIsDemoBusy] = useState(false)
  const runDemo = async (action) => {
    setIsDemoBusy(true)
    await action()
    await refreshAll()
    setIsDemoBusy(false)
  }
  const demo = {
    isServerDemo,
    isDemoMode,
    isBusy: isDemoBusy,
    leave: () => runDemo(() => toggleDemoMode(false)),
    reset: () => runDemo(resetDemoState),
    dropConnection: () => simulateConnectionDrop(5000),
    sendTestSos: () =>
      runDemo(async () => {
        const result = await createIncident(TEST_SOS)
        if (!result.success) notify({ message: 'The test SOS was not sent', type: 'error' })
      }),
  }

  const dataStatus = describeDataStatus({
    modes: {
      Incidents: incidents.dataMode,
      Units: fleet.fleetDataMode,
      Shelters: shelters.shelterDataMode,
      Hazards: situation.dataProvenance,
    },
    connectivity: incidents.connectivityStatus,
    isServerDemo,
  })

  return { incidents, groups, placeOf, fleet, shelters, situation, demo, dataStatus, refreshAll }
}
