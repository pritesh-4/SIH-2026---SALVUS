import { useCallback, useEffect, useState } from 'react'
import {
  clearEmergencyCache,
  loadEmergencyCache,
  saveEmergencyCache,
} from '../../lib/emergencyCache'
import { joinRoom, leaveRoom, subscribeToEvent } from '../../lib/realtime/socket'
import {
  hasUnitAssigned,
  incidentStateFromEvent,
  shouldAcceptStatusUpdate,
} from '../../lib/stateMachine'
import { fetchActiveIncident } from '../../services/api'

const EVENTS = [
  'incident.response_state_changed',
  'assignment.created',
  'assignment.status_changed',
  'assignment.reassigned',
]

/**
 * The citizen's open SOS, on every page except the SOS page, which follows it in full itself.
 * The cache only bridges the time until the server has answered.
 */
export const useActiveEmergency = ({ isEnabled }) => {
  const [incident, setIncident] = useState(() => loadEmergencyCache()?.cachedIncident || null)
  const incidentId = incident?.id || null

  useEffect(() => {
    if (!isEnabled) return
    let isCurrent = true
    const sync = async () => {
      const result = await fetchActiveIncident({ incidentId: loadEmergencyCache()?.incidentId })
      if (!isCurrent || !result.success) return // Offline: keep what we knew
      if (result.data && !result.isTerminal) {
        saveEmergencyCache(result.data, result.responder)
        setIncident({ ...result.data, assigned_responder: result.responder })
      } else {
        clearEmergencyCache()
        setIncident(null)
      }
    }
    sync()
    window.addEventListener('storage', sync) // Another tab sent or closed an SOS
    window.addEventListener('online', sync)
    return () => {
      isCurrent = false
      window.removeEventListener('storage', sync)
      window.removeEventListener('online', sync)
    }
  }, [isEnabled])

  useEffect(() => {
    if (!isEnabled || !incidentId) return
    const room = `incident:${incidentId}`
    joinRoom(room)
    const handleEvent = (payload) => {
      if ((payload.incident_id || payload.id) !== incidentId) return
      const { status, updatedAt } = incidentStateFromEvent(payload)
      setIncident((current) => {
        if (!current) return current
        const isNewer = shouldAcceptStatusUpdate(current.status, status, {
          currentUpdatedAt: current.updated_at,
          incomingUpdatedAt: updatedAt,
        })
        if (!isNewer) return current
        return {
          ...current,
          status,
          updated_at: updatedAt || current.updated_at,
          assigned_responder: hasUnitAssigned(status)
            ? payload.responder || current.assigned_responder
            : null,
        }
      })
    }
    const unsubscribes = EVENTS.map((event) => subscribeToEvent(event, handleEvent))
    return () => {
      leaveRoom(room)
      unsubscribes.forEach((unsubscribe) => unsubscribe())
    }
  }, [isEnabled, incidentId])

  const dismiss = useCallback(() => {
    clearEmergencyCache()
    setIncident(null)
  }, [])

  return { incident: incident?.status === 'CANCELLED' ? null : incident, dismiss }
}
