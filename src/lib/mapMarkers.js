/**
 * Map markers and popups as HTML strings, because Leaflet takes strings and not React nodes.
 *
 * Every value that comes from a report, a feed or an account goes through escapeHtml: this
 * HTML runs in a dispatcher's browser, and anyone can file a report.
 */
import { TERMINAL_STATUSES, hasUnitAssigned } from './stateMachine.js'

// Lucide icons (ISC licence), copied from the installed lucide-react package
const ICONS = {
  boat: '<path d="M12 10.189V14"/><path d="M12 2v3"/><path d="M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6"/><path d="M19.38 20A11.6 11.6 0 0 0 21 14l-8.188-3.639a2 2 0 0 0-1.624 0L3 14a11.6 11.6 0 0 0 2.81 7.76"/><path d="M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1s1.2 1 2.5 1c2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/>',
  ambulance:
    '<path d="M10 10H6"/><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.28a1 1 0 0 0-.684-.948l-1.923-.641a1 1 0 0 1-.578-.502l-1.539-3.076A1 1 0 0 0 16.382 8H14"/><path d="M8 8v4"/><path d="M9 18h6"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  truck:
    '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  shelter:
    '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  sos: '<path d="M7 18v-6a5 5 0 1 1 10 0v6"/><path d="M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z"/><path d="M21 12h1"/><path d="M18.5 4.5 18 5"/><path d="M2 12h1"/><path d="M12 2v1"/><path d="m4.929 4.929.707.707"/><path d="M12 12v6"/>',
  report:
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  done: '<path d="M20 6 9 17l-5-5"/>',
  hospital:
    '<path d="M12 7v4"/><path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M14 9h-4"/><path d="M18 11h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 21V5a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16"/>',
  pharmacy:
    '<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/>',
  police:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  fire: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
  clinic:
    '<path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/>',
  place:
    '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
}

const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ENTITIES[char])

/** Red: danger with no help yet. Amber: waiting for a person. Teal: a unit is on it. */
export const incidentTone = (incident) => {
  if (TERMINAL_STATUSES.has(incident.status)) return 'neutral'
  if (hasUnitAssigned(incident.status)) return 'accent'
  return incident.is_sos || incident.severity === 'CRITICAL' ? 'critical' : 'warning'
}

export const incidentIcon = (incident) =>
  incident.status === 'RESOLVED' ? 'done' : incident.is_sos ? 'sos' : 'report'

export const unitIcon = (capability) =>
  ({ FLOOD_BOAT: 'boat', AMBULANCE: 'ambulance' })[capability] || 'truck'

const PLACE_KINDS = {
  hospital: { icon: 'hospital', label: 'Hospital' },
  clinic: { icon: 'clinic', label: 'Clinic' },
  pharmacy: { icon: 'pharmacy', label: 'Pharmacy' },
  police: { icon: 'police', label: 'Police station' },
  fire_station: { icon: 'fire', label: 'Fire station' },
  emergency: { icon: 'ambulance', label: 'Ambulance' },
  ambulance: { icon: 'ambulance', label: 'Ambulance' },
  shelter: { icon: 'shelter', label: 'Shelter' },
}

export const placeKind = (category) =>
  PLACE_KINDS[category?.toLowerCase()] || { icon: 'place', label: 'Place' }

export const pinHtml = ({
  icon,
  tone = 'neutral',
  square = false,
  selected = false,
  dim = false,
}) => {
  const classes = [
    'map-pin',
    `map-pin-${tone}`,
    square && 'map-pin-square',
    selected && 'map-pin-selected',
    dim && 'map-pin-dim',
  ].filter(Boolean)
  return `<div class="${classes.join(' ')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[icon] || ICONS.place}</svg></div>`
}

/** A popup: one title and up to a few plain lines. Empty lines are left out. */
export const popupHtml = (title, lines = []) =>
  `<strong>${escapeHtml(title)}</strong>${lines
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('')}`
