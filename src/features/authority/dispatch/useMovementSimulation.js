import { useState, useEffect, useRef, useCallback } from 'react'
import { sendSimulationStep, advanceResponderLifecycle } from '../../../services/api'

/**
 * Demo only: drives the assigned unit along the current route.
 *
 * The route is copied when the run starts. Recalculated routes get shorter as the unit moves,
 * so following the live one would skip points.
 */
export const useMovementSimulation = ({
  activeRoute = null,
  selectedIncident = null,
  assignedUnit = null,
  onStatusMessage = null,
} = {}) => {
  const [runningIncidentId, setRunningIncidentId] = useState(null)
  const [speed, setSpeed] = useState(1) // 1x, 2x, 5x
  const runRef = useRef(null)
  const isSendingRef = useRef(false)

  const isRunning = runningIncidentId !== null && runningIncidentId === selectedIncident?.id

  useEffect(() => {
    if (!isRunning) return

    const timer = setInterval(
      async () => {
        const run = runRef.current
        if (!run || isSendingRef.current) return
        isSendingRef.current = true
        try {
          if (run.step >= run.coordinates.length) {
            clearInterval(timer)
            setRunningIncidentId(null)
            await advanceResponderLifecycle(run.unitId, 'ON_SCENE', 'simulation_engine')
            onStatusMessage?.('Simulated unit reached the incident', 'success')
            return
          }
          const [latitude, longitude] = run.coordinates[run.step]
          const isLastStretch = run.step >= run.coordinates.length - 3
          await sendSimulationStep({
            responder_id: run.unitId,
            incident_id: run.incidentId,
            step_index: run.step,
            total_steps: run.coordinates.length,
            latitude,
            longitude,
            target_status: run.step === 0 ? 'EN_ROUTE' : isLastStretch ? 'NEARBY' : null,
          })
          run.step += 1
        } finally {
          isSendingRef.current = false
        }
      },
      Math.max(200, 1000 / speed)
    )
    return () => clearInterval(timer)
  }, [isRunning, speed, onStatusMessage])

  const toggle = useCallback(() => {
    if (isRunning) {
      setRunningIncidentId(null)
      return
    }
    if (!assignedUnit || !selectedIncident || !activeRoute?.coordinates?.length) {
      onStatusMessage?.('There is no route to simulate yet', 'warning')
      return
    }
    runRef.current = {
      unitId: assignedUnit.id,
      incidentId: selectedIncident.id,
      coordinates: activeRoute.coordinates,
      step: 0,
    }
    setRunningIncidentId(selectedIncident.id)
  }, [isRunning, assignedUnit, selectedIncident, activeRoute, onStatusMessage])

  return { isRunning, speed, setSpeed, toggle }
}
