import { useCallback, useState } from 'react'
import { assignResponder, reassignResponder, reconcileAssignmentState } from '../../../services/api'
import { notify } from '../../../lib/notifications'
import { needsReview } from '../incidents/incidentUtils'
import { useDispatchRecommendation } from './useDispatchRecommendation'
import { useIncidentTriage } from './useIncidentTriage'
import { useMovementSimulation } from './useMovementSimulation'

const tell = (message, type = 'info') =>
  notify({ message, type, duration: type === 'error' ? 7000 : 4000 })

/**
 * Everything a dispatcher can do with the open incident: review it, send or change a unit,
 * follow it and close it. Sending a unit always needs a second, explicit confirmation.
 */
export const useIncidentDesk = ({ incidents, fleet }) => {
  const { selectedIncident, changeStatus, refetch } = incidents
  const assignedUnit = fleet.currentlyAssignedResponder

  const [pendingUnit, setPendingUnit] = useState(null)
  const [sendError, setSendError] = useState(null)
  const [isSending, setIsSending] = useState(false)
  const [isAdvancing, setIsAdvancing] = useState(false)

  const dispatch = useDispatchRecommendation({
    selectedIncident,
    liveResponders: fleet.liveResponders,
    currentlyAssignedResponder: assignedUnit,
  })
  const triage = useIncidentTriage({ onRefetch: refetch, onStatusMessage: tell })
  const simulation = useMovementSimulation({
    activeRoute: dispatch.activeRoute,
    selectedIncident,
    assignedUnit,
    onStatusMessage: tell,
  })

  const requestUnit = useCallback(
    (unit) => {
      if (!selectedIncident || needsReview(selectedIncident.status)) {
        tell('Verify this report before sending a unit', 'warning')
        return
      }
      setSendError(null)
      setPendingUnit({ unit, incidentId: selectedIncident.id })
    },
    [selectedIncident]
  )

  const cancelRequest = useCallback(() => setPendingUnit(null), [])

  const confirmUnit = async () => {
    if (!pendingUnit || !selectedIncident || isSending) return
    const { unit } = pendingUnit
    const incidentId = selectedIncident.id
    setIsSending(true)
    setSendError(null)

    const result = assignedUnit
      ? await reassignResponder(unit.id, incidentId)
      : await assignResponder(unit.id, incidentId)

    // After a timeout the server may still have sent the unit. Ask before calling it a failure
    const isUnclear =
      !result.success &&
      (['TIMEOUT', 'ECONNABORTED', 'ERR_NETWORK'].includes(result.error?.code) ||
        result.error?.retryable)
    const isSent =
      result.success ||
      (isUnclear && (await reconcileAssignmentState(incidentId, unit.id)).reconciled)

    setIsSending(false)
    if (isSent) {
      setPendingUnit(null)
      dispatch.dismissRecommendationShift()
      tell(`${unit.unit_name} is assigned to ${selectedIncident.ticket_id}`, 'success')
      refetch(true)
      fleet.loadFleet()
    } else {
      setSendError(result.error?.message || 'The unit could not be sent.')
      dispatch.refreshCandidates()
    }
  }

  const setStatus = async (status, message) => {
    const result = await changeStatus(selectedIncident.id, status)
    if (result.success) {
      tell(message, 'success')
      fleet.loadFleet()
    } else {
      tell(result.error || 'The status could not be changed', 'error')
      refetch(true)
    }
    return result.success
  }

  /** The backend closes the incident when its unit goes back to AVAILABLE from the scene */
  const advanceUnit = async (status, message) => {
    if (!assignedUnit || isAdvancing) return
    setIsAdvancing(true)
    const result = await fleet.advanceLifecycle(assignedUnit.id, status)
    setIsAdvancing(false)
    if (result.success) tell(message, 'success')
    else tell(result.error?.message || 'The status could not be changed', 'error')
    refetch(true)
  }

  return {
    assignedUnit,
    dispatch,
    triage,
    simulation,
    // Closing or switching the incident also drops an unconfirmed request
    pendingUnit: pendingUnit?.incidentId === selectedIncident?.id ? pendingUnit?.unit : null,
    sendError,
    isSending,
    isAdvancing,
    requestUnit,
    cancelRequest,
    confirmUnit,
    setStatus,
    advanceUnit,
  }
}
