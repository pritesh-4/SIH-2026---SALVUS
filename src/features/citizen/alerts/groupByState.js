const RANK = { CRITICAL: 0, WARNING: 1 }
const rank = (alert) => RANK[alert.severity] ?? 2

/** The most serious first */
export const bySeverity = (a, b) => rank(a) - rank(b)

/** [state, alerts] pairs in alphabetical order, without the alerts that are already shown. */
export const groupByState = (alerts, shownIds = []) => {
  const groups = {}
  for (const alert of [...alerts].sort(bySeverity)) {
    if (!shownIds.includes(alert.id)) (groups[alert.state || 'Other places'] ||= []).push(alert)
  }
  return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
}
