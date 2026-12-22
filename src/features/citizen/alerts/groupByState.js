const RANK = { CRITICAL: 0, WARNING: 1 }
const rank = (alert) => RANK[alert.severity] ?? 2

const SEVERITY = {
  CRITICAL: { label: 'Danger', variant: 'critical' },
  WARNING: { label: 'Warning', variant: 'warning' },
}
export const severityBadge = (alert) =>
  SEVERITY[alert.severity] || { label: 'Watch', variant: 'neutral' }

/** The most serious first */
export const bySeverity = (a, b) => rank(a) - rank(b)

const OTHER = 'Other places'

/** [state, alerts] pairs in alphabetical order, other places last, without the alerts that are already shown. */
export const groupByState = (alerts, shownIds = []) => {
  const groups = {}
  for (const alert of [...alerts].sort(bySeverity)) {
    if (!shownIds.includes(alert.id)) (groups[alert.state || OTHER] ||= []).push(alert)
  }
  return Object.entries(groups).sort(
    ([a], [b]) => (a === OTHER) - (b === OTHER) || a.localeCompare(b)
  )
}
