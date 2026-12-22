import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupByState } from './groupByState.js'

test('alerts elsewhere are grouped by state, serious first, without the near ones', () => {
  const alerts = [
    { id: 'near', state: 'Bihar', severity: 'CRITICAL' },
    { id: 'watch', state: 'Bihar', severity: 'WATCH' },
    { id: 'danger', state: 'Bihar', severity: 'CRITICAL' },
    { id: 'sea', state: null, severity: 'WARNING' },
    { id: 'hill', state: 'Assam', severity: 'WARNING' },
  ]
  const groups = groupByState(alerts, ['near']).map(([state, list]) => [
    state,
    list.map(({ id }) => id),
  ])
  assert.deepEqual(groups, [
    ['Assam', ['hill']],
    ['Bihar', ['danger', 'watch']],
    ['Other places', ['sea']],
  ])
})
