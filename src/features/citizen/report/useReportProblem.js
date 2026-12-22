import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { useLocation } from '../../../hooks/useLocation'
import { validateAttachmentFile } from '../../../lib/attachmentUtils'
import { generateIdempotencyKey } from '../../../lib/emergencyCache'
import { createIncident, uploadIncidentAttachment } from '../../../services/api'

const DRAFT_KEY = 'salvus_draft_incident_report'
const EMPTY = { type: '', severity: 'MEDIUM', description: '', phone: '', people: '1' }

const readDraft = () => {
  try {
    return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(DRAFT_KEY)) }
  } catch {
    return EMPTY // An unreadable draft is worth nothing
  }
}

/** One report of a hazard that is not an SOS. The words survive a reload, the photo does not. */
export const useReportProblem = () => {
  const { user } = useAuth()
  const { location } = useLocation()
  const [values, setValues] = useState(readDraft)
  const [point, setPoint] = useState(() =>
    location.latitude == null
      ? null
      : {
          latitude: location.latitude,
          longitude: location.longitude,
          name: location.landmarkName || null,
        }
  )
  const [photo, setPhoto] = useState(null) // { file, url }
  const [errors, setErrors] = useState({})
  // editing, sending, photo-failed (the report itself is in), sent
  const [status, setStatus] = useState('editing')
  const [incident, setIncident] = useState(null)
  const keyRef = useRef(null) // The same for every retry, so one problem stays one report

  useEffect(() => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(values))
  }, [values])

  const photoUrl = photo?.url
  useEffect(() => () => photoUrl && URL.revokeObjectURL(photoUrl), [photoUrl])

  const clearError = (name) => setErrors((current) => ({ ...current, [name]: null }))
  const setValue = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }))
    clearError(name)
  }

  const choosePhoto = (file) => {
    const { valid, error } = validateAttachmentFile(file)
    setErrors((current) => ({ ...current, photo: valid ? null : error }))
    setPhoto(valid ? { file, url: URL.createObjectURL(file) } : null)
  }

  const uploadPhoto = async (incidentId) => {
    setStatus('sending')
    const result = await uploadIncidentAttachment(incidentId, photo.file)
    setStatus(result.success ? 'sent' : 'photo-failed')
  }

  const send = async () => {
    const people = Number(values.people)
    const found = {
      type: values.type ? null : 'Choose what is wrong',
      point: point ? null : 'Show where the problem is',
      people: Number.isInteger(people) && people >= 1 && people <= 10000 ? null : 'Enter 1 or more',
    }
    setErrors(found)
    if (Object.values(found).some(Boolean)) return
    setStatus('sending')
    keyRef.current ||= generateIdempotencyKey('haz_rep')
    const result = await createIncident({
      type: values.type,
      severity: values.severity,
      description:
        [values.description.trim(), point.name && `Near ${point.name}.`]
          .filter(Boolean)
          .join('\n') || 'No description given.',
      reporter_name: user?.name || 'Citizen',
      reporter_phone: values.phone.trim() || null,
      latitude: point.latitude,
      longitude: point.longitude,
      affected_count: people,
      is_sos: false,
      idempotency_key: keyRef.current,
    })
    if (!result.success || !result.data) {
      setErrors({ form: 'Your report was not sent. Check your connection and try again.' })
      setStatus('editing')
      return
    }
    setIncident(result.data)
    sessionStorage.removeItem(DRAFT_KEY)
    if (photo) await uploadPhoto(result.data.id)
    else setStatus('sent')
  }

  return {
    values,
    setValue,
    point,
    setPoint: (next) => {
      setPoint(next)
      clearError('point')
    },
    photo,
    choosePhoto,
    removePhoto: () => setPhoto(null),
    errors,
    status,
    incident,
    send,
    retryPhoto: () => uploadPhoto(incident.id),
    skipPhoto: () => setStatus('sent'),
  }
}
