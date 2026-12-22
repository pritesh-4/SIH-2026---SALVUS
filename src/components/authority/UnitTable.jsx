import { getCapabilityLabel } from '../../features/authority/incidents/incidentUtils'
import { matchesSearch } from '../../features/authority/records'
import { Badge, Button, EmptyState } from '../ui'
import { RecordTable, TableFilters } from './RecordTable'

const STATUSES = {
  AVAILABLE: { label: 'Free', variant: 'safe' },
  ASSIGNED: { label: 'Assigned', variant: 'info' },
  EN_ROUTE: { label: 'On the way', variant: 'info' },
  NEARBY: { label: 'Almost there', variant: 'info' },
  ON_SCENE: { label: 'On scene', variant: 'info' },
  OFFLINE: { label: 'Offline', variant: 'neutral' },
}

export const UnitTable = ({ units, filters, onEdit, onUpdateStatus }) => {
  const shown = units.filter(
    (unit) =>
      (!filters.status || unit.status === filters.status) &&
      matchesSearch(filters.query, [
        unit.unit_name,
        unit.team_lead,
        unit.vehicle_type,
        unit.radio_channel,
        getCapabilityLabel(unit.capability),
      ])
  )
  const columns = [
    {
      header: 'Unit',
      cell: (unit) => (
        <>
          <span className="block font-semibold">{unit.unit_name}</span>
          <span className="block text-salvus-text-secondary">
            {getCapabilityLabel(unit.capability)}
          </span>
          <span className="block text-salvus-text-secondary md:hidden">{unit.team_lead}</span>
        </>
      ),
    },
    {
      header: 'Status',
      cell: (unit) => {
        const status = STATUSES[unit.status] || { label: unit.status, variant: 'neutral' }
        return <Badge variant={status.variant}>{status.label}</Badge>
      },
    },
    {
      header: 'Leader',
      wide: true,
      cell: (unit) => (
        <>
          <span className="block">{unit.team_lead}</span>
          <span className="block text-salvus-text-secondary">{unit.radio_channel}</span>
        </>
      ),
    },
    {
      header: 'On board',
      wide: true,
      numeric: true,
      cell: (unit) => `${unit.current_load ?? 0} of ${unit.max_capacity}`,
    },
    {
      header: 'Actions',
      isActions: true,
      cell: (unit) => (
        <>
          {!unit.assigned_incident_id && (
            <Button
              variant="quiet"
              aria-label={
                unit.status === 'OFFLINE'
                  ? `Mark ${unit.unit_name} free`
                  : `Take ${unit.unit_name} offline`
              }
              onClick={() =>
                onUpdateStatus(unit.id, unit.status === 'OFFLINE' ? 'AVAILABLE' : 'OFFLINE')
              }
            >
              {unit.status === 'OFFLINE' ? 'Mark free' : 'Take offline'}
            </Button>
          )}
          <Button
            variant="secondary"
            aria-label={`Edit ${unit.unit_name}`}
            onClick={() => onEdit(unit)}
          >
            Edit
          </Button>
        </>
      ),
    },
  ]

  return (
    <>
      <TableFilters
        searchHint="Name, type, leader or radio"
        filters={filters}
        statuses={STATUSES}
      />
      {shown.length ? (
        <RecordTable caption="Rescue units" columns={columns} rows={shown} />
      ) : (
        <EmptyState
          title="No unit matches"
          description="Change the search or the status to see more units."
        />
      )}
    </>
  )
}

export default UnitTable
