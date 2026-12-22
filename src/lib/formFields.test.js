import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changedValues, shownFields, validateFields } from './formFields.js'

const FIELDS = [
  { name: 'name', label: 'Name', required: true },
  { name: 'beds', label: 'Beds', type: 'number', required: true, integer: true, min: 1 },
  {
    name: 'free',
    label: 'Free',
    type: 'number',
    min: 0,
    check: (v) => Number(v.free) > Number(v.beds) && 'Too many',
  },
  { name: 'extras', label: 'Extras', type: 'list' },
  { name: 'role', label: 'Role', type: 'select', required: true },
  {
    name: 'unit',
    label: 'Unit',
    type: 'select',
    required: true,
    showIf: (v) => v.role === 'RESPONDER',
  },
  { name: 'password', label: 'Password', type: 'password', minLength: 10 },
]
const GOOD = { name: ' Hall ', beds: '20', free: '5', extras: 'Water, , Beds', role: 'AUTHORITY' }

test('validateFields names what is wrong and passes a good form', () => {
  assert.deepEqual(validateFields(FIELDS, GOOD), {})
  assert.deepEqual(validateFields(FIELDS, { beds: '2.5', free: '9', password: 'short' }), {
    name: 'Fill this in',
    beds: 'Use a whole number',
    free: 'Too many',
    role: 'Choose one',
    password: 'Use 10 characters or more',
  })
  assert.equal(validateFields(FIELDS, { ...GOOD, beds: '0' }).beds, 'Must be 1 or more')
  assert.equal(validateFields(FIELDS, { ...GOOD, beds: 'x' }).beds, 'Use a number')
})

test('a hidden field is neither required nor sent', () => {
  assert.equal(
    shownFields(FIELDS, GOOD).some((field) => field.name === 'unit'),
    false
  )
  assert.equal(validateFields(FIELDS, { ...GOOD, role: 'RESPONDER' }).unit, 'Choose one')
  assert.equal('unit' in changedValues(FIELDS, { ...GOOD, unit: 'u1' }), false)
})

test('changedValues sends numbers and lists, and leaves empty fields out', () => {
  assert.deepEqual(changedValues(FIELDS, GOOD), {
    name: 'Hall',
    beds: 20,
    free: 5,
    extras: ['Water', 'Beds'],
    role: 'AUTHORITY',
  })
  assert.equal(changedValues(FIELDS, { password: ' ten chars ' }).password, ' ten chars ')
})

test('an edit sends only what changed, and an emptied list counts as a change', () => {
  assert.deepEqual(changedValues(FIELDS, { ...GOOD, free: '7' }, GOOD), { free: 7 })
  assert.deepEqual(changedValues(FIELDS, { ...GOOD, extras: '' }, GOOD), { extras: [] })
  assert.deepEqual(changedValues(FIELDS, GOOD, GOOD), {})
  assert.deepEqual(changedValues(FIELDS, { ...GOOD, beds: 20 }, { ...GOOD, beds: 20 }), {})
})

test('an emptied field is sent only when emptying it means something', () => {
  const fields = [{ name: 'phone' }, { name: 'medicines', clearable: true }]
  const initial = { phone: '100', medicines: 'Insulin' }
  assert.deepEqual(changedValues(fields, { phone: '', medicines: '' }, initial), { medicines: '' })
})
