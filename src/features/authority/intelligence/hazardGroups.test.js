import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupHazards } from './hazardGroups.js'

const KOLKATA = [{ latitude: 22.57, longitude: 88.36 }]
const local = { id: 'local', severity: 'WATCH', latitude: 22.6, longitude: 88.4 }
const localBad = { ...local, id: 'local-critical', severity: 'CRITICAL' }
const kashmir = { id: 'kashmir', severity: 'CRITICAL', latitude: 34.2, longitude: 75 }
const cyclone = { ...kashmir, id: 'wide', affected_radius_km: 5000 }
const nowhere = { id: 'no-position', severity: 'WARNING', latitude: null, longitude: null }
const ids = (list) => list.map(({ id }) => id)

test('near warnings come first, the most serious on top, and no unplaced one is hidden', () => {
  const { near, elsewhere } = groupHazards([local, kashmir, nowhere, cyclone, localBad], KOLKATA)
  assert.deepEqual(ids(near), ['wide', 'local-critical', 'no-position', 'local'])
  assert.deepEqual(ids(elsewhere), ['kashmir'])
})

test('without units or shelters every warning counts as near', () => {
  assert.equal(groupHazards([local, kashmir], []).elsewhere.length, 0)
})
