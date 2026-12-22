/**
 * One honest label for how fresh the authority screens are.
 *
 * @param {Object} input
 * @param {Record<string, string>} input.modes Data mode per feed, keyed by its display name
 * @param {string} input.connectivity Socket state
 * @param {boolean} input.isServerDemo The server itself holds sample records
 */
export const describeDataStatus = ({ modes, connectivity, isServerDemo }) => {
  const feedsIn = (...wanted) =>
    Object.keys(modes)
      .filter((name) => wanted.includes(modes[name]))
      .join(', ')

  const down = feedsIn('UNAVAILABLE')
  const old = feedsIn('STALE', 'PARTIAL')

  if (down) return { kind: 'problem', label: 'Data missing', detail: `Could not load: ${down}` }
  if (connectivity !== 'CONNECTED') {
    return {
      kind: 'problem',
      label: 'Reconnecting',
      detail: 'Live updates are paused. What you see may be out of date.',
    }
  }
  if (old) return { kind: 'problem', label: 'Out of date', detail: `Not up to date: ${old}` }
  if (isServerDemo || feedsIn('SIMULATED')) {
    return {
      kind: 'simulated',
      label: '[SIMULATION]',
      detail: 'Practice data, not real emergencies.',
    }
  }
  return { kind: 'live', label: 'Live', detail: 'All feeds are up to date.' }
}
