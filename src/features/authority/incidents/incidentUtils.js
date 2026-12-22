import { TERMINAL_STATUSES, hasUnitAssigned } from '../../../lib/stateMachine.js'

const STATUS_LABELS = {
  NEW: 'New',
  TRIAGE_PENDING: 'To review',
  VERIFIED: 'Needs a unit',
  ASSIGNED: 'Unit assigned',
  EN_ROUTE: 'On the way',
  NEARBY: 'Almost there',
  ON_SCENE: 'On scene',
  RESOLVED: 'Resolved',
  CANCELLED: 'Cancelled',
}

const TYPE_LABELS = {
  flood: 'Flood',
  fire: 'Fire',
  medical: 'Medical emergency',
  hazard: 'Hazard',
  power_line: 'Fallen power line',
  structural: 'Building damage',
  other: 'Other emergency',
}

const CAPABILITY_LABELS = {
  FLOOD_BOAT: 'Flood boat',
  AMBULANCE: 'Ambulance',
  STRETCHER_TEAM: 'Stretcher team',
  DEBRIS_CLEAR: 'Debris clearing',
  HAZMAT: 'Hazardous materials',
}

const SEVERITY = {
  CRITICAL: { label: 'Critical', variant: 'critical', weight: 4 },
  HIGH: { label: 'High', variant: 'warning', weight: 3 },
  MEDIUM: { label: 'Medium', variant: 'neutral', weight: 2 },
  LOW: { label: 'Low', variant: 'neutral', weight: 1 },
}

/** "power_line" or "SOME_VALUE" as words, for a value without its own label */
const asWords = (value) => {
  const words = String(value || '')
    .replace(/_/g, ' ')
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const toOptions = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }))
export const TYPE_OPTIONS = toOptions(TYPE_LABELS)
export const CAPABILITY_OPTIONS = toOptions(CAPABILITY_LABELS)
export const SEVERITY_OPTIONS = Object.entries(SEVERITY).map(([value, { label }]) => ({
  value,
  label,
}))

export const getTypeLabel = (type) => TYPE_LABELS[type] || asWords(type) || 'Emergency'
export const getCapabilityLabel = (capability) =>
  CAPABILITY_LABELS[capability] || asWords(capability) || 'Not set'

export const getStatusBadge = (status) => ({
  label: STATUS_LABELS[status] || asWords(status),
  variant: TERMINAL_STATUSES.has(status) ? 'neutral' : hasUnitAssigned(status) ? 'info' : 'warning',
})

export const getSeverityBadge = (severity) =>
  SEVERITY[severity] || { label: asWords(severity), variant: 'neutral' }

/** Reports nobody has checked yet */
export const needsReview = (status) => status === 'NEW' || status === 'TRIAGE_PENDING'

/** The one thing to do next for an incident */
export const getNextStep = (status) => {
  if (TERMINAL_STATUSES.has(status)) return 'closed'
  if (needsReview(status)) return 'review'
  if (status === 'ON_SCENE') return 'resolve'
  return hasUnitAssigned(status) ? 'track' : 'send'
}

/** "just now", "12 min", "3 h" or "2 days": how long ago, or how long someone has waited */
export const formatAge = (timestamp, now = Date.now()) => {
  const minutes = Math.floor((now - new Date(timestamp).getTime()) / 60000)
  if (!timestamp || Number.isNaN(minutes)) return ''
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h`
  return `${Math.floor(minutes / (24 * 60))} days`
}

/** "850 m" or "2.5 km" */
export const formatKm = (km) => (km < 1 ? `${Math.round(km * 100) * 10} m` : `${km.toFixed(1)} km`)

/** Why a unit fits, in plain words, from the points the server gave it */
export const describeFit = (unit) => {
  const points = unit.explanation?.breakdown
  if (!points) return null
  const equipment =
    points.capability_score >= points.max_weights.capability
      ? 'Has the right equipment'
      : 'Can help, but another kind of unit would fit better'
  return points.availability_score >= points.max_weights.availability
    ? `${equipment}. Free now.`
    : `${equipment}.`
}

/** One line of the incident history */
export const describeEvent = (event) =>
  event.new_status && event.new_status !== event.previous_status
    ? getStatusBadge(event.new_status).label
    : asWords(event.event_type?.replace(/\./g, ' ')) || 'Updated'

/** The AI's view, when it differs from what the citizen reported */
export const getTriageDifferences = (incident) => {
  const triage = incident.ai_triage
  if (!triage) return []
  return [
    triage.incident_type &&
      triage.incident_type !== incident.type &&
      `${getTypeLabel(triage.incident_type)} instead of ${getTypeLabel(incident.type)}`,
    triage.severity &&
      triage.severity !== incident.severity &&
      `${getSeverityBadge(triage.severity).label} severity instead of ${getSeverityBadge(incident.severity).label}`,
  ].filter(Boolean)
}

const time = (value) => new Date(value || 0).getTime() || 0

/** SOS first, then severity, then whoever has waited longest */
const byUrgency = (a, b) =>
  Number(Boolean(b.is_sos)) - Number(Boolean(a.is_sos)) ||
  (SEVERITY[b.severity]?.weight || 0) - (SEVERITY[a.severity]?.weight || 0) ||
  time(a.created_at) - time(b.created_at)

/** Needs action: no unit sent yet. In progress: a unit is on it. Closed: resolved or cancelled. */
export const groupIncidents = (incidents) => {
  const list = Array.isArray(incidents) ? incidents : []
  const isClosed = (incident) => TERMINAL_STATUSES.has(incident.status)
  const isInProgress = (incident) => hasUnitAssigned(incident.status) && !isClosed(incident)
  return {
    needsAction: list.filter((i) => !isClosed(i) && !isInProgress(i)).sort(byUrgency),
    inProgress: list.filter(isInProgress).sort(byUrgency),
    closed: list
      .filter(isClosed)
      .sort((a, b) => time(b.updated_at || b.created_at) - time(a.updated_at || a.created_at)),
  }
}

export const calculateDistanceKm = (lat1, lon1, lat2, lon2) => {
  if (
    typeof lat1 !== 'number' ||
    typeof lon1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lon2 !== 'number'
  ) {
    return null
  }
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return Math.round(R * c * 10) / 10
}
