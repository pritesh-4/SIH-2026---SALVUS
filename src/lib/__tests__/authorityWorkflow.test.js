import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  describeFit,
  formatAge,
  formatKm,
  getNextStep,
  getTriageDifferences,
  groupIncidents,
} from '../../features/authority/incidents/incidentUtils.js'
import { describeDataStatus } from '../../features/authority/dataStatus.js'

const incident = (id, status, extra = {}) => ({ id, status, severity: 'MEDIUM', ...extra })

describe('Authority incident workflow', () => {
  it('puts every incident in exactly one group', () => {
    const statuses = [
      'NEW',
      'TRIAGE_PENDING',
      'VERIFIED',
      'ASSIGNED',
      'EN_ROUTE',
      'NEARBY',
      'ON_SCENE',
      'RESOLVED',
      'CANCELLED',
    ]
    const groups = groupIncidents(statuses.map((status) => incident(status, status)))
    const ids = (list) => list.map((i) => i.id).sort()
    assert.deepEqual(ids(groups.needsAction), ['NEW', 'TRIAGE_PENDING', 'VERIFIED'])
    assert.deepEqual(ids(groups.inProgress), ['ASSIGNED', 'EN_ROUTE', 'NEARBY', 'ON_SCENE'])
    assert.deepEqual(ids(groups.closed), ['CANCELLED', 'RESOLVED'])
    assert.deepEqual(groupIncidents(null), { needsAction: [], inProgress: [], closed: [] })
  })

  it('sorts SOS first, then severity, then the longest wait', () => {
    const { needsAction } = groupIncidents([
      incident('late', 'NEW', { severity: 'HIGH', created_at: '2026-12-22T10:05:00Z' }),
      incident('critical', 'NEW', { severity: 'CRITICAL', created_at: '2026-12-22T10:06:00Z' }),
      incident('early', 'NEW', { severity: 'HIGH', created_at: '2026-12-22T10:00:00Z' }),
      incident('sos', 'VERIFIED', { is_sos: true, created_at: '2026-12-22T10:09:00Z' }),
    ])
    assert.deepEqual(
      needsAction.map((i) => i.id),
      ['sos', 'critical', 'early', 'late']
    )
  })

  it('never offers a unit before a person has verified the report', () => {
    assert.equal(getNextStep('NEW'), 'review')
    assert.equal(getNextStep('TRIAGE_PENDING'), 'review')
    assert.equal(getNextStep('VERIFIED'), 'send')
    assert.equal(getNextStep('ASSIGNED'), 'track')
    assert.equal(getNextStep('NEARBY'), 'track')
    assert.equal(getNextStep('ON_SCENE'), 'resolve')
    assert.equal(getNextStep('CANCELLED'), 'closed')
  })
})

describe('Authority incident wording', () => {
  it('shows how long someone has waited', () => {
    const now = Date.parse('2026-12-22T12:00:00Z')
    assert.equal(formatAge('2026-12-22T11:59:40Z', now), 'just now')
    assert.equal(formatAge('2026-12-22T11:48:00Z', now), '12 min')
    assert.equal(formatAge('2026-12-22T09:00:00Z', now), '3 h')
    assert.equal(formatAge('2026-12-19T12:00:00Z', now), '3 days')
    assert.equal(formatAge(null, now), '')
  })

  it('explains a unit in plain words', () => {
    const unit = (capability, availability) => ({
      explanation: {
        breakdown: {
          capability_score: capability,
          availability_score: availability,
          max_weights: { capability: 30, availability: 20 },
        },
      },
    })
    assert.equal(describeFit(unit(30, 20)), 'Has the right equipment. Free now.')
    assert.match(describeFit(unit(15, 10)), /another kind of unit would fit better\.$/)
    assert.equal(describeFit({}), null)
    assert.equal(formatKm(0.846), '850 m')
    assert.equal(formatKm(2.466), '2.5 km')
  })

  it('points out where the AI disagrees with the report', () => {
    const report = { type: 'flood', severity: 'MEDIUM' }
    assert.deepEqual(getTriageDifferences(report), [])
    assert.deepEqual(
      getTriageDifferences({
        ...report,
        ai_triage: { incident_type: 'flood', severity: 'CRITICAL' },
      }),
      ['Critical severity instead of Medium']
    )
  })
})

describe('Authority data status', () => {
  const live = { Incidents: 'LIVE', Units: 'LIVE' }
  const status = (input) =>
    describeDataStatus({ modes: live, connectivity: 'CONNECTED', isServerDemo: false, ...input })

  it('says live only when everything is live and real', () => {
    assert.equal(status({}).kind, 'live')
    assert.equal(status({ isServerDemo: true }).kind, 'simulated')
    assert.equal(status({ modes: { ...live, Units: 'SIMULATED' } }).kind, 'simulated')
  })

  it('names the problem before anything else', () => {
    assert.equal(status({ connectivity: 'RECONNECTING', isServerDemo: true }).kind, 'problem')
    assert.match(status({ modes: { ...live, Units: 'STALE' } }).detail, /Units/)
    assert.match(status({ modes: { ...live, Units: 'UNAVAILABLE' } }).detail, /Units/)
  })
})
