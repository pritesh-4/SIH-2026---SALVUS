import { Navigation } from 'lucide-react'
import { Card, LinkButton, LoadingState } from '../ui'
import { SimulatedBadge } from '../common/SimulatedBadge'

const asDistance = (shelter) => {
  const distance = shelter.distance_formatted || `${shelter.distance_km?.toFixed(1)} km away`
  return shelter.estimated_walk_min != null
    ? `${distance}, about ${shelter.estimated_walk_min} min on foot`
    : distance
}

/** The closest open shelter, its free beds and the way there. */
export const NearestShelter = ({ shelter, isLoading, hasLocation }) => (
  <Card>
    <h2 className="text-h3 font-semibold">Nearest shelter</h2>
    {isLoading ? (
      <LoadingState variant="skeleton" label="Looking for shelters" lines={3} className="mt-3" />
    ) : shelter ? (
      <>
        <p className="mt-2 font-medium">{shelter.name}</p>
        <p className="mt-1 text-sm text-salvus-text-secondary">{asDistance(shelter)}</p>
        <p className="mt-1 text-sm tabular-nums">
          {shelter.available_beds} of {shelter.total_beds} beds free
        </p>
        {shelter.is_safe === false && (
          <p className="mt-2 text-sm font-medium text-salvus-warning-text">
            It is close to a hazard. Check Alerts before you go.
          </p>
        )}
        {shelter.provenance === 'SEEDED_DEMO' && <SimulatedBadge className="mt-2" />}
        <LinkButton
          to={`/citizen/map?shelterId=${shelter.id}&action=route`}
          Icon={Navigation}
          className="mt-4"
        >
          Show the way
        </LinkButton>
      </>
    ) : (
      <p className="mt-2 text-sm text-salvus-text-secondary">
        {hasLocation
          ? 'We found no open shelter near you. Look on the map, or call 112 for help.'
          : 'Share your location to see it.'}
      </p>
    )}
  </Card>
)

export default NearestShelter
