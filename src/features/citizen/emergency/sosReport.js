export const SOS_KINDS = [
  {
    value: 'other',
    label: 'Not sure or something else',
    text: 'The kind of emergency is not known.',
  },
  { value: 'flood', label: 'Flood', text: 'Flood.' },
  { value: 'fire', label: 'Fire', text: 'Fire.' },
  { value: 'medical', label: 'Injured or ill', text: 'Someone is injured or ill.' },
  {
    value: 'structural',
    label: 'Trapped or building damaged',
    text: 'Trapped, or a damaged building.',
  },
]

/** The SOS as the server wants it. It says so when a person, not the GPS, gave the position. */
export const sosReport = ({ kind, position, name, phone, idempotencyKey }) => {
  const chosen = SOS_KINDS.find(({ value }) => value === kind) || SOS_KINDS[0]
  const nearby = position.name ? ` near ${position.name}` : ''
  return {
    type: chosen.value,
    severity: 'CRITICAL',
    description: `SOS from the app. ${chosen.text}${
      position.isManual ? ` Position chosen by hand${nearby}, not by GPS.` : ''
    }`,
    reporter_name: name || 'Citizen',
    reporter_phone: phone || null,
    latitude: position.latitude,
    longitude: position.longitude,
    affected_count: 1,
    is_sos: true,
    idempotency_key: idempotencyKey,
  }
}
