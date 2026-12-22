import { calculateDistanceKm } from '../../features/authority/incidents/incidentUtils'
import { Badge, Button, Card, EmptyState, LoadingState } from '../ui'

const STATUSES = {
  OPEN: { label: 'Open', variant: 'safe' },
  NEAR_CAPACITY: { label: 'Almost full', variant: 'warning' },
  FULL: { label: 'Full', variant: 'critical' },
  CLOSED: { label: 'Closed', variant: 'neutral' },
}

const STEP = 25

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

/** Shelters with their free beds, and buttons to keep the count right. */
export const ShelterPanel = ({
  liveShelters = [],
  liveHazards = [],
  isLoading = false,
  onAdjustBeds,
}) => {
  if (isLoading && !liveShelters.length) {
    return <LoadingState variant="skeleton" lines={6} label="Loading shelters" />
  }
  if (!liveShelters.length) return <EmptyState title="No shelters yet" />

  return (
    <Card padding="none">
      <ul className="divide-y divide-salvus-border">
        {liveShelters.map((shelter) => {
          const status = STATUSES[shelter.status] || { label: 'Unknown', variant: 'neutral' }
          const free = shelter.available_beds
          return (
            <li key={shelter.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
              <div className="min-w-0 grow basis-60 text-sm">
                <h2 className="font-semibold">{shelter.name}</h2>
                <p className="text-salvus-text-secondary">{shelter.address}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge variant={status.variant}>{status.label}</Badge>
                  {isNearHazard(shelter, liveHazards) && (
                    <Badge variant="critical">Near a hazard</Badge>
                  )}
                </div>
              </div>
              <p className="text-sm tabular-nums">
                <strong className="block text-h2 font-semibold">{free ?? 'Unknown'}</strong>
                of {shelter.total_beds ?? 'unknown'} beds free
              </p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={!free}
                  aria-label={`${STEP} people arrived at ${shelter.name}`}
                  onClick={() => onAdjustBeds(shelter.id, free, -STEP)}
                >
                  {STEP} arrived
                </Button>
                <Button
                  variant="secondary"
                  disabled={free == null || free >= shelter.total_beds}
                  aria-label={`${STEP} people left ${shelter.name}`}
                  onClick={() => onAdjustBeds(shelter.id, free, STEP)}
                >
                  {STEP} left
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

export default ShelterPanel
