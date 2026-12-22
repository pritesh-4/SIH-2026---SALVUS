import {
  CAPABILITY_OPTIONS,
  getCapabilityLabel,
} from '../../features/authority/incidents/incidentUtils'
import { Badge, Button, Card, EmptyState, FormField, LoadingState, Select } from '../ui'

const STATUSES = {
  AVAILABLE: { label: 'Free', variant: 'safe' },
  ASSIGNED: { label: 'Assigned', variant: 'info' },
  EN_ROUTE: { label: 'On the way', variant: 'info' },
  NEARBY: { label: 'Almost there', variant: 'info' },
  ON_SCENE: { label: 'On scene', variant: 'info' },
  OFFLINE: { label: 'Offline', variant: 'neutral' },
}

const Filter = ({ id, label, options, value, onChange }) => (
  <FormField label={label} htmlFor={id}>
    <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="all">All</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  </FormField>
)

const Unit = ({ unit, isOpen, onToggle, onUpdateStatus }) => {
  const status = STATUSES[unit.status] || { label: unit.status, variant: 'neutral' }
  return (
    <li>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="flex w-full cursor-pointer items-center justify-between gap-4 p-4 text-left text-sm hover:bg-salvus-surface-hover"
      >
        <span className="min-w-0">
          <span className="block font-semibold">{unit.unit_name}</span>
          <span className="block text-salvus-text-secondary">
            {getCapabilityLabel(unit.capability)}
          </span>
        </span>
        <Badge variant={status.variant}>{status.label}</Badge>
      </button>
      {isOpen && (
        <div className="space-y-4 px-4 pb-4 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            <dt className="text-salvus-text-secondary">Leader</dt>
            <dd>{unit.team_lead || 'Not set'}</dd>
            <dt className="text-salvus-text-secondary">Vehicle</dt>
            <dd>{unit.vehicle_type || 'Not set'}</dd>
            <dt className="text-salvus-text-secondary">Radio</dt>
            <dd>{unit.radio_channel || 'Not set'}</dd>
            <dt className="text-salvus-text-secondary">On board</dt>
            <dd className="tabular-nums">
              {unit.current_load ?? 0} of {unit.max_capacity ?? 'unknown'}
            </dd>
          </dl>
          {unit.assigned_incident_id ? (
            <p className="text-salvus-text-secondary">
              Change its status in the incident it is working on.
            </p>
          ) : (
            <Button
              variant="secondary"
              onClick={() =>
                onUpdateStatus(unit.id, unit.status === 'OFFLINE' ? 'AVAILABLE' : 'OFFLINE')
              }
            >
              {unit.status === 'OFFLINE' ? 'Mark free' : 'Take offline'}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

/** Units with filters. One opens at a time and shows its details. */
export const ResponderPanel = ({
  filteredFleet = [],
  isLoadingFleet = false,
  fleetCapabilityFilter = 'all',
  fleetStatusFilter = 'all',
  selectedResponderDetail = null,
  onCapabilityFilterChange,
  onStatusFilterChange,
  onSelectResponderDetail,
  onCloseResponderDetail,
  onUpdateResponderStatus,
}) => (
  <div className="space-y-4">
    <div className="grid grid-cols-2 gap-3 sm:max-w-md">
      <Filter
        id="unit-kind"
        label="Type"
        options={CAPABILITY_OPTIONS}
        value={fleetCapabilityFilter}
        onChange={onCapabilityFilterChange}
      />
      <Filter
        id="unit-status"
        label="Status"
        options={Object.entries(STATUSES).map(([value, { label }]) => ({ value, label }))}
        value={fleetStatusFilter}
        onChange={onStatusFilterChange}
      />
    </div>
    {isLoadingFleet && !filteredFleet.length ? (
      <LoadingState variant="skeleton" lines={6} label="Loading units" />
    ) : filteredFleet.length ? (
      <Card padding="none" className="overflow-hidden">
        <ul className="divide-y divide-salvus-border">
          {filteredFleet.map((unit) => {
            const isOpen = selectedResponderDetail?.id === unit.id
            return (
              <Unit
                key={unit.id}
                unit={unit}
                isOpen={isOpen}
                onToggle={() => (isOpen ? onCloseResponderDetail() : onSelectResponderDetail(unit))}
                onUpdateStatus={onUpdateResponderStatus}
              />
            )
          })}
        </ul>
      </Card>
    ) : (
      <EmptyState title="No unit matches" description="Change the filters to see more units." />
    )}
  </div>
)

export default ResponderPanel
