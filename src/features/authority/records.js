import { CAPABILITY_OPTIONS } from './incidents/incidentUtils.js'

/** The forms of the Units, Shelters and Team pages, as fields for FormDialog. */

const POSITION = [
  {
    name: 'latitude',
    label: 'Latitude',
    type: 'number',
    min: -90,
    max: 90,
    required: true,
    half: true,
  },
  {
    name: 'longitude',
    label: 'Longitude',
    type: 'number',
    min: -180,
    max: 180,
    required: true,
    half: true,
  },
]

export const UNIT_FIELDS = [
  { name: 'unit_name', label: 'Unit name', required: true, half: true },
  {
    name: 'capability',
    label: 'Type',
    type: 'select',
    options: CAPABILITY_OPTIONS,
    required: true,
    half: true,
  },
  { name: 'team_lead', label: 'Leader', required: true, half: true },
  { name: 'vehicle_type', label: 'Vehicle', required: true, half: true },
  { name: 'radio_channel', label: 'Radio channel', required: true, half: true },
  {
    name: 'max_capacity',
    label: 'People it can carry',
    type: 'number',
    integer: true,
    min: 1,
    max: 1000,
    defaultValue: '6',
    required: true,
    half: true,
  },
  ...POSITION,
]

const DETAILS = [
  { name: 'name', label: 'Shelter name', required: true },
  { name: 'address', label: 'Address', required: true },
  {
    name: 'total_beds',
    label: 'Beds in total',
    type: 'number',
    integer: true,
    min: 1,
    max: 1000000,
    required: true,
    half: true,
  },
  {
    name: 'supplies_status',
    label: 'Supplies',
    half: true,
    helperText: 'Example: food for 3 days',
  },
  {
    name: 'amenities',
    label: 'What people find there',
    type: 'list',
    helperText: 'Separate with commas. Example: drinking water, first aid, generator',
  },
]

export const NEW_SHELTER_FIELDS = [...DETAILS, ...POSITION]
export const EDIT_SHELTER_FIELDS = [
  {
    name: 'status',
    label: 'Open to people',
    type: 'select',
    required: true,
    options: [
      { value: 'OPEN', label: 'Open' },
      { value: 'CLOSED', label: 'Closed' },
    ],
  },
  ...DETAILS,
  ...POSITION,
]
export const bedFieldsFor = (shelter) => [
  {
    name: 'available_beds',
    label: 'Beds free now',
    type: 'number',
    integer: true,
    min: 0,
    max: shelter.total_beds,
    required: true,
    helperText: `This shelter has ${shelter.total_beds} beds.`,
  },
]

/** A shelter as the values of the edit form */
export const shelterFormValues = (shelter) => ({
  ...shelter,
  status: shelter.status === 'CLOSED' ? 'CLOSED' : 'OPEN',
  amenities: (shelter.amenities || []).join(', '),
})

export const ROLES = { AUTHORITY: 'Dispatcher', RESPONDER: 'Rescue team' }

const unitField = (units) => ({
  name: 'responder_id',
  label: 'Unit',
  type: 'select',
  required: true,
  options: units.map((unit) => ({ value: unit.id, label: unit.unit_name })),
  showIf: ({ role }) => role === 'RESPONDER',
})

export const newMemberFields = (units) => [
  { name: 'full_name', label: 'Full name', required: true },
  {
    name: 'role',
    label: 'Role',
    type: 'select',
    required: true,
    options: Object.entries(ROLES).map(([value, label]) => ({ value, label })),
    helperText: 'A dispatcher sees every incident. A rescue team sees only its own missions.',
  },
  unitField(units),
  { name: 'email', label: 'Email', type: 'email', required: true },
  {
    name: 'password',
    label: 'First password',
    type: 'password',
    autoComplete: 'new-password',
    minLength: 10,
    required: true,
    helperText: '10 characters or more. They can change it after signing in.',
  },
]

export const editMemberFields = (member, units, ownId) => [
  { name: 'full_name', label: 'Full name', required: true },
  unitField(units),
  // Your own password needs the old one too: "Change password" in the account menu
  ...(member.id === ownId
    ? []
    : [
        {
          name: 'password',
          label: 'New password',
          type: 'password',
          autoComplete: 'new-password',
          minLength: 10,
          helperText: 'Leave empty to keep the old one. A new one signs them out everywhere.',
        },
      ]),
]

/** Every word of the search has to be somewhere in the record's texts. */
export const matchesSearch = (query, texts) => {
  const haystack = texts.filter(Boolean).join(' ').toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word))
}
