import { Link } from 'react-router-dom'
import { bySeverity, severityBadge } from '../../features/citizen/alerts/groupByState'
import { SimulatedBadge } from '../common/SimulatedBadge'
import { Badge, Card, LoadingState } from '../ui'

const SHOWN = 4

/** The most serious alerts near the citizen or, without a place, of all. */
export const TopAlerts = ({ alerts, status, hasLocation }) => {
  let content
  if (status === 'IDLE' || status === 'LOADING') {
    content = <LoadingState variant="skeleton" lines={3} label="Loading alerts" className="mt-3" />
  } else if (status === 'UNAVAILABLE' || status === 'ERROR') {
    content = (
      <p className="mt-2 text-sm text-salvus-text-secondary">
        We can’t load alerts right now. This does not mean your area is safe.
      </p>
    )
  } else if (!alerts.length) {
    content = (
      <p className="mt-2 text-sm text-salvus-text-secondary">
        {hasLocation
          ? 'There are no alerts within 25 km of you.'
          : 'No service lists an alert right now.'}
      </p>
    )
  } else {
    content = (
      <ul className="mt-2 divide-y divide-salvus-border">
        {[...alerts]
          .sort((a, b) => bySeverity(a, b) || !a.state - !b.state) // then India first
          .slice(0, SHOWN)
          .map((alert) => {
            const severity = severityBadge(alert)
            return (
              <li key={alert.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="line-clamp-2 font-medium">{alert.title}</span>
                  <span className="block truncate text-salvus-text-secondary">
                    {alert.distanceKm != null ? alert.distanceFormatted : alert.affectedArea}
                  </span>
                  {!alert.verified && <SimulatedBadge />}
                </span>
                <Badge variant={severity.variant}>{severity.label}</Badge>
              </li>
            )
          })}
      </ul>
    )
  }
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-h3 font-semibold">
          {hasLocation ? 'Alerts near you' : 'Latest alerts'}
        </h2>
        <Link
          to="/citizen/alerts"
          className="-my-2 inline-flex min-h-11 items-center text-sm font-semibold text-salvus-info-text underline underline-offset-2"
        >
          {alerts.length > SHOWN ? `See all ${alerts.length}` : 'Open alerts'}
        </Link>
      </div>
      {content}
    </Card>
  )
}

export default TopAlerts
