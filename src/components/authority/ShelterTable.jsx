import { calculateDistanceKm } from '../../features/authority/incidents/incidentUtils'
import { matchesSearch } from '../../features/authority/records'
import { Badge, Button, EmptyState } from '../ui'
import { RecordTable, TableFilters } from './RecordTable'

const STATUSES = {
  OPEN: { label: 'Open', variant: 'safe' },
  NEAR_CAPACITY: { label: 'Almost full', variant: 'warning' },
  FULL: { label: 'Full', variant: 'critical' },
  CLOSED: { label: 'Closed', variant: 'neutral' },
}

const isNearHazard = (shelter, hazards) =>
  hazards.some((hazard) => {
    if (hazard.severity !== 'CRITICAL' && hazard.severity !== 'WARNING') return false
    const km = calculateDistanceKm(
      shelter.latitude,
      shelter.longitude,
      hazard.latitude,
      hazard.longitude
    )
    return km !== null && km <= Math.max(0.6, (hazard.affected_radius_km || 2) * 0.5)
  })

export const ShelterTable = ({ shelters, hazards, filters, onEdit, onUpdateBeds }) => {
  const shown = shelters.filter(
    (shelter) =>
      (!filters.status || shelter.status === filters.status) &&
      matchesSearch(filters.query, [shelter.name, shelter.address, ...(shelter.amenities || [])])
  )
  const free = (shelter) => (
    <span className="whitespace-nowrap tabular-nums">
      <strong className="text-base font-semibold">{shelter.available_beds}</strong> of{' '}
      {shelter.total_beds}
    </span>
  )
  const columns = [
    {
      header: 'Shelter',
      cell: (shelter) => (
        <>
          <span className="block font-semibold">{shelter.name}</span>
          <span className="block text-salvus-text-secondary">{shelter.address}</span>
          <span className="mt-1 block md:hidden">
            {free(shelter)} {shelter.status === 'CLOSED' ? 'beds' : 'beds free'}
          </span>
        </>
      ),
    },
    {
      header: 'Status',
      cell: (shelter) => {
        const status = STATUSES[shelter.status] || { label: 'Unknown', variant: 'neutral' }
        return (
          <span className="flex flex-wrap gap-1.5">
            <Badge variant={status.variant}>{status.label}</Badge>
            {isNearHazard(shelter, hazards) && <Badge variant="critical">Near a hazard</Badge>}
          </span>
        )
      },
    },
    { header: 'Beds free', wide: true, numeric: true, cell: free },
    {
      header: 'Actions',
      isActions: true,
      cell: (shelter) => (
        <>
          <Button
            variant="quiet"
            aria-label={`Update beds at ${shelter.name}`}
            onClick={() => onUpdateBeds(shelter)}
          >
            Update beds
          </Button>
          <Button
            variant="secondary"
            aria-label={`Edit ${shelter.name}`}
            onClick={() => onEdit(shelter)}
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
        searchHint="Name, address or what it offers"
        filters={filters}
        statuses={STATUSES}
      />
      {shown.length ? (
        <RecordTable caption="Shelters" columns={columns} rows={shown} />
      ) : (
        <EmptyState
          title="No shelter matches"
          description="Change the search or the status to see more shelters."
        />
      )}
    </>
  )
}

export default ShelterTable
