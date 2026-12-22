import test from 'node:test'
import assert from 'node:assert/strict'
import { alertsForMap, areaFrame } from './areaMap.js'

test('the overview map frames the country until the citizen has a place', () => {
  assert.equal(areaFrame({ latitude: null }).fitSignal, 'india')
  const here = { latitude: 22.5, longitude: 88.3 }
  const shelters = Array.from({ length: 9 }, (_, i) => ({ latitude: 22 + i, longitude: 88 }))
  const frame = areaFrame(here, shelters)
  assert.deepEqual(frame.fitPoints[0], [22.5, 88.3])
  assert.equal(frame.fitPoints.length, 6, 'the citizen and the five nearest shelters')
  assert.notEqual(areaFrame(here).fitSignal, frame.fitSignal, 'framed again once shelters arrive')
})

test('an alert is drawn once, with its radius, and only if it has a point', () => {
  const near = { id: 'a', latitude: 0, longitude: 0, radiusKm: 12 }
  const shown = alertsForMap([near, { ...near }, { id: 'b', latitude: null, longitude: null }])
  assert.equal(shown.length, 1)
  assert.equal(shown[0].affected_radius_km, 12)
})
