import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { nounOf, sosMessage, sosSteps } from './sosProgress.js'
import { sosReport } from './sosReport.js'

const incident = { created_at: '2026-01-01T10:00:00Z', events: [] }
const done = (state) =>
  sosSteps(state, incident)
    .filter((step) => step.isDone)
    .map((step) => step.id)

describe('What a citizen sees of their SOS', () => {
  it('ticks only the steps that were reached, also for the states in between', () => {
    assert.deepEqual(done('TRIAGING'), ['SOS_ACTIVE'])
    assert.deepEqual(done('VERIFIED'), ['SOS_ACTIVE', 'VERIFIED'])
    assert.deepEqual(done('NEARBY'), ['SOS_ACTIVE', 'VERIFIED', 'ASSIGNED'])
    assert.equal(done('ON_SCENE').length, 4)
  })

  it('opens "team sent" again when the unit is called away', () => {
    const events = [{ new_status: 'ASSIGNED', created_at: '2026-01-01T10:05:00Z' }]
    const step = sosSteps('VERIFIED', { ...incident, events }).find(({ id }) => id === 'ASSIGNED')
    assert.deepEqual([step.isDone, step.time], [false, null])
  })

  it('does not call an ordinary report an SOS', () => {
    const report = { ...incident, is_sos: false }
    assert.equal(sosSteps('SOS_ACTIVE', report)[0].label, 'Report received')
    assert.equal(sosMessage('SOS_ACTIVE', null, nounOf(report)).title, 'Your report was received')
    assert.equal(nounOf(incident), 'SOS')
  })

  it('names the real unit and never invents one', () => {
    assert.match(sosMessage('EN_ROUTE', 'Boat 7').title, /^Boat 7/)
    assert.match(sosMessage('EN_ROUTE').title, /^A rescue team/)
  })

  it('tells the coordinator when the position is not from GPS', () => {
    const position = { latitude: 1, longitude: 2, name: 'Town hall', isManual: true }
    const manual = sosReport({ kind: 'fire', position, idempotencyKey: 'k' })
    assert.match(manual.description, /chosen by hand near Town hall, not by GPS/)
    assert.equal(manual.type, 'fire')
    const gps = sosReport({ kind: 'nonsense', position: { latitude: 1, longitude: 2 } })
    assert.doesNotMatch(gps.description, /by hand/)
    assert.equal(gps.type, 'other')
  })
})
