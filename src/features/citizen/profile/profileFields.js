const asOptions = (values) => values.map((value) => ({ value, label: value }))

const BLOOD_GROUPS = [
  ...asOptions(['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']),
  { value: 'UNKNOWN', label: 'Not known' },
]

// The values are what the server and the rescue teams already use. Only the words are plainer
const MOBILITY = [
  { value: 'Fully Mobile / Ambulatory', label: 'I can walk' },
  { value: 'Assisted Walker / Cane Required', label: 'I need help or a cane to walk' },
  { value: 'Wheelchair Access Required', label: 'I use a wheelchair' },
  { value: 'Non-Ambulatory / Stretcher Transfer Required', label: 'I can’t leave my bed' },
]

const RELATIONSHIPS = asOptions([
  'Father',
  'Mother',
  'Spouse',
  'Sister',
  'Brother',
  'Child',
  'Neighbor',
  'Friend / Colleague',
  'Physician / Caregiver',
  'Other',
])

const labelOf = (options, value) => options.find((option) => option.value === value)?.label || value
export const bloodGroupLabel = (value) => labelOf(BLOOD_GROUPS, value || 'UNKNOWN')
export const mobilityLabel = (value) => labelOf(MOBILITY, value)

export const PERSON_FIELDS = [
  { name: 'full_name', label: 'Full name', required: true, autoComplete: 'name' },
  { name: 'phone', label: 'Phone', autoComplete: 'tel', half: true, clearable: true },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email', half: true },
  {
    name: 'registered_address',
    label: 'Home address',
    autoComplete: 'street-address',
    clearable: true,
  },
]

export const MEDICAL_FIELDS = [
  { name: 'blood_group', label: 'Blood group', type: 'select', options: BLOOD_GROUPS, half: true },
  { name: 'mobility_note', label: 'Moving around', type: 'select', options: MOBILITY, half: true },
  {
    name: 'conditions',
    label: 'Illnesses',
    type: 'list',
    helperText: 'Separate them with commas, like: asthma, diabetes',
  },
  { name: 'allergies', label: 'Allergies', type: 'list', helperText: 'Separate them with commas' },
  { name: 'medications_note', label: 'Medicines', clearable: true },
]

const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
]

// "Father" may be saved as "Father / Neighbor" by an older version: keep such a value choosable
export const contactFields = (current) => {
  const isKnown = !current || RELATIONSHIPS.some(({ value }) => value === current)
  return [
    { name: 'name', label: 'Name', required: true, half: true },
    {
      name: 'relationship',
      label: 'Who is it?',
      type: 'select',
      options: isKnown ? RELATIONSHIPS : [...asOptions([current]), ...RELATIONSHIPS],
      required: true,
      half: true,
    },
    { name: 'phone', label: 'Phone', required: true, minLength: 5 },
    {
      name: 'notify_on_sos',
      label: 'Text them when I send an SOS',
      type: 'select',
      options: YES_NO,
      required: true,
      defaultValue: 'yes',
      half: true,
    },
    {
      name: 'is_primary',
      label: 'First person to call',
      type: 'select',
      options: YES_NO,
      required: true,
      defaultValue: 'no',
      half: true,
    },
  ]
}

const yesNo = (value) => (value ? 'yes' : 'no')
export const toContactForm = (contact) => ({
  ...contact,
  notify_on_sos: yesNo(contact.notify_on_sos),
  is_primary: yesNo(contact.is_primary),
})

/** The form's yes and no as the true and false the server takes. */
export const fromContactForm = (values) =>
  Object.fromEntries(
    Object.entries(values).map(([name, value]) =>
      name === 'notify_on_sos' || name === 'is_primary' ? [name, value === 'yes'] : [name, value]
    )
  )
