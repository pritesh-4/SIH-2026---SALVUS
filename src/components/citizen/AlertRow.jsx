import { ChevronDown, ExternalLink } from 'lucide-react'
import { formatRelativeFreshness } from '../../lib/freshness'
import { SimulatedBadge } from '../common/SimulatedBadge'
import { Badge } from '../ui'

const SEVERITY = {
  CRITICAL: { label: 'Danger', variant: 'critical' },
  WARNING: { label: 'Warning', variant: 'warning' },
}

const until = (time) =>
  time && !isNaN(new Date(time))
    ? `Until ${new Date(time).toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`
    : null

const Part = ({ title, children }) =>
  children && (
    <div>
      <h4 className="font-semibold">{title}</h4>
      <p className="mt-0.5">{children}</p>
    </div>
  )

/** One alert. Opening it shows what to do and marks it as read. */
export const AlertRow = ({ alert, isNew = false, onRead = null }) => {
  const severity = SEVERITY[alert.severity] || { label: 'Watch', variant: 'neutral' }
  return (
    <details className="group" onToggle={(event) => event.currentTarget.open && onRead?.(alert.id)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-start gap-3 p-4 hover:bg-salvus-surface-hover">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{alert.title}</h3>
            {isNew && <Badge variant="info">New</Badge>}
            {!alert.verified && <SimulatedBadge />}
          </span>
          <span className="mt-1 block text-sm text-salvus-text-secondary">
            {alert.distanceKm != null ? alert.distanceFormatted : alert.affectedArea}
          </span>
        </span>
        <Badge variant={severity.variant}>{severity.label}</Badge>
        <ChevronDown
          className="mt-0.5 h-5 w-5 shrink-0 text-salvus-text-secondary transition-transform duration-150 group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="max-w-prose space-y-3 px-4 pb-4 text-sm">
        <Part title="What to do">{alert.whatToDo}</Part>
        <Part title="What to avoid">{alert.whatToAvoid}</Part>
        <Part title="Details">{alert.description}</Part>
        <Part title="Area">{alert.affectedArea}</Part>
        <p className="text-salvus-text-secondary">
          {[
            `From ${alert.source}`,
            formatRelativeFreshness(alert.issuedAt, 'Issued'),
            until(alert.expiresAt),
          ]
            .filter(Boolean)
            .join('. ')}
        </p>
        {alert.sourceUrl?.startsWith('http') && (
          <a
            href={alert.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-salvus-info-text underline underline-offset-2"
          >
            Open the source
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        )}
      </div>
    </details>
  )
}

export default AlertRow
