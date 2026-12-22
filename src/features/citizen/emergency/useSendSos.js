import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { useLocation } from '../../../hooks/useLocation'
import { generateIdempotencyKey, saveEmergencyCache } from '../../../lib/emergencyCache'
import { getCurrentLocation } from '../../../lib/location'
import { createIncident } from '../../../services/api'
import { fetchCitizenProfile } from '../../../services/profileService'
import { sosReport } from './sosReport'

const FRESH_MS = 60000

/**
 * Sends one SOS. It needs a real position: when the GPS gives none the person points to it,
 * because an SOS from a guessed place sends the rescue team to the wrong door.
 */
export const useSendSos = ({ onSent }) => {
  const { user } = useAuth()
  const { location } = useLocation()
  // idle, locating, choosing (no GPS), sending, failed
  const [status, setStatus] = useState('idle')
  const [point, setPoint] = useState(null)
  const phoneRef = useRef(null)
  const keyRef = useRef(null) // The same for every retry, so one emergency stays one SOS

  useEffect(() => {
    fetchCitizenProfile().then((result) => {
      phoneRef.current = result.data?.phone || null
    })
  }, [])

  const post = async (kind, position) => {
    setStatus('sending')
    keyRef.current ||= generateIdempotencyKey('sos_cit')
    const result = await createIncident(
      sosReport({
        kind,
        position,
        name: user?.name,
        phone: phoneRef.current,
        idempotencyKey: keyRef.current,
      })
    )
    if (!result.success || !result.data) {
      setStatus('failed')
      return
    }
    saveEmergencyCache(result.data)
    onSent(result.data)
  }

  const send = async (kind) => {
    if (point) return post(kind, { ...point, isManual: true })
    if (location.source === 'BROWSER' && Date.now() - location.timestamp < FRESH_MS) {
      return post(kind, location)
    }
    setStatus('locating')
    const result = await getCurrentLocation({ timeout: 6000, force: true })
    if (result.success && result.model?.latitude != null) return post(kind, result.model)
    if (location.source === 'LANDMARK') {
      setPoint({
        latitude: location.latitude,
        longitude: location.longitude,
        name: location.landmarkName,
      })
    }
    setStatus('choosing')
  }

  return { status, point, setPoint, needsPoint: Boolean(point) || status === 'choosing', send }
}
