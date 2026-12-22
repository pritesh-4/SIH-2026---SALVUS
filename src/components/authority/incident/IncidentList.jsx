import { useState } from 'react'
import { ChevronDown, CircleCheck, Search, Siren, TriangleAlert } from 'lucide-react'
import {
  formatAge,
  getSeverityBadge,
  getStatusBadge,
  getTypeLabel,
} from '../../../features/authority/incidents/incidentUtils'
import { cn } from '../../../lib/utils'
import { Badge, EmptyState, ErrorState, Input, LoadingState } from '../../ui'

const IncidentRow = ({ incident, place, isSelected, isNew, now, onSelect }) => {
  const severity = getSeverityBadge(incident.severity)
  const status = getStatusBadge(incident.status)
  const isUrgent = incident.severity === 'CRITICAL' || incident.severity === 'HIGH'
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(incident)}
        aria-current={isSelected ? 'true' : undefined}
        className={cn(
          'block w-full cursor-pointer px-4 py-3 text-left transition-colors',
          isSelected
            ? 'bg-salvus-accent-bg'
            : isNew
              ? 'bg-salvus-warning-bg'
              : 'hover:bg-salvus-surface-hover'
        )}
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate font-semibold text-salvus-text-primary">
            {getTypeLabel(incident.type)}
          </span>
          <span className="shrink-0 text-sm tabular-nums text-salvus-text-secondary">
            {formatAge(incident.created_at, now)}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-sm text-salvus-text-secondary">
          {place || 'Finding the place name'}
        </span>
        <span className="block truncate text-sm text-salvus-text-secondary">
          {incident.description}
        </span>
        <span className="mt-2 flex flex-wrap gap-1.5">
          {incident.is_sos && (
            <Badge variant="critical" size="sm" icon={<Siren className="h-3.5 w-3.5" />}>
              SOS
            </Badge>
          )}
          {isUrgent && (
            <Badge
              variant={severity.variant}
              size="sm"
              icon={<TriangleAlert className="h-3.5 w-3.5" />}
            >
              {severity.label}
            </Badge>
          )}
          <Badge variant={status.variant === 'info' ? 'info' : 'neutral'} size="sm">
            {status.label}
          </Badge>
        </span>
      </button>
    </li>
  )
}

const Group = ({ title, incidents, emptyText, isCollapsible = false, ...rowProps }) => {
  const [isExpanded, setIsExpanded] = useState(!isCollapsible)
  const { selectedId, newId, placeOf, ...shared } = rowProps
  const heading = (
    <>
      {title}
      <span className="font-normal tabular-nums text-salvus-text-secondary">
        {incidents.length}
      </span>
    </>
  )
  return (
    <section aria-label={title} className="border-t border-salvus-border">
      <h2 className="text-sm font-semibold text-salvus-text-primary">
        {isCollapsible ? (
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((open) => !open)}
            className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 text-left hover:bg-salvus-surface-hover"
          >
            {heading}
            <ChevronDown
              className={cn('ml-auto h-4 w-4 transition-transform', isExpanded && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
        ) : (
          <span className="flex min-h-11 items-center gap-2 px-4">{heading}</span>
        )}
      </h2>
      {isExpanded &&
        (incidents.length ? (
          <ul className="divide-y divide-salvus-border border-t border-salvus-border">
            {incidents.map((incident) => (
              <IncidentRow
                key={incident.id}
                incident={incident}
                place={placeOf(incident)}
                isSelected={incident.id === selectedId}
                isNew={incident.id === newId}
                {...shared}
              />
            ))}
          </ul>
        ) : (
          <p className="px-4 pb-4 text-sm text-salvus-text-secondary">{emptyText}</p>
        ))}
    </section>
  )
}

const matches = (incident, words) => {
  const text = [
    incident.ticket_id,
    incident.location_name,
    incident.description,
    getTypeLabel(incident.type),
  ]
    .join(' ')
    .toLowerCase()
  return words.every((word) => text.includes(word))
}

/** All incidents by what has to happen next. The most urgent one is always at the top. */
export const IncidentList = ({
  groups,
  selectedId = null,
  newIncident = null,
  isLoading = false,
  error = null,
  now,
  placeOf,
  onSelect,
  onRetry,
}) => {
  const [query, setQuery] = useState('')
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const find = (list) => (words.length ? list.filter((item) => matches(item, words)) : list)
  const total = groups.needsAction.length + groups.inProgress.length + groups.closed.length
  const rowProps = { selectedId, newId: newIncident?.id, now, placeOf, onSelect }

  let content
  if (isLoading && !total) {
    content = (
      <LoadingState variant="skeleton" lines={8} label="Loading incidents" className="p-4" />
    )
  } else if (error && !total) {
    content = (
      <ErrorState title="Incidents could not be loaded" description={error} onRetry={onRetry} />
    )
  } else if (!total) {
    content = (
      <EmptyState
        icon={<CircleCheck className="h-6 w-6" />}
        title="No incidents"
        description="New reports appear here by themselves, the most urgent first."
      />
    )
  } else {
    content = (
      <>
        <Group
          title="Needs action"
          incidents={find(groups.needsAction)}
          emptyText={words.length ? 'No match.' : 'Every report has been handled.'}
          {...rowProps}
        />
        <Group
          title="In progress"
          incidents={find(groups.inProgress)}
          emptyText={words.length ? 'No match.' : 'No unit is out right now.'}
          {...rowProps}
        />
        <Group
          key={words.length ? 'searching' : 'browsing'}
          title="Closed"
          incidents={find(groups.closed)}
          emptyText={words.length ? 'No match.' : 'Nothing has been closed yet.'}
          isCollapsible={!words.length}
          {...rowProps}
        />
      </>
    )
  }

  return (
    <div>
      <div className="px-4 pb-3 pt-4">
        <h1 className="text-h2 font-semibold">Incidents</h1>
        <div className="relative mt-3">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-salvus-text-muted"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search incidents"
            placeholder="Place, type or number"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-9"
          />
        </div>
      </div>
      <p role="status" className="sr-only">
        {newIncident &&
          `New ${newIncident.is_sos ? 'SOS' : 'report'}: ${getTypeLabel(newIncident.type)}`}
      </p>
      {content}
    </div>
  )
}

export default IncidentList
