import { placeKind } from '../../lib/mapMarkers'
import { Badge, EmptyState, ErrorState, LoadingState } from '../ui'

/** The places as a list, for everyone who can't or won't use the map. */
export const PlaceList = ({ places, status, isSilent, isShort, onSelect, onRetry }) => {
  if (status === 'loading') {
    return <LoadingState variant="skeleton" lines={8} label="Looking for places" className="p-4" />
  }
  if (status === 'failed' || (isSilent && !places.length)) {
    return (
      <ErrorState
        title="We can’t load these places right now"
        description="There may still be help near you. Call 112 if it is urgent."
        onRetry={onRetry}
      />
    )
  }
  if (!places.length) {
    return (
      <EmptyState
        title="Nothing found"
        description="No place within 10 km matches. Try another word or show all kinds."
      />
    )
  }
  return (
    <>
      <ul className="divide-y divide-salvus-border">
        {places.map((place) => (
          <li key={place.id}>
            <button
              type="button"
              onClick={() => onSelect(place)}
              className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-sm hover:bg-salvus-surface-hover"
            >
              <span className="min-w-0 flex-1">
                <strong className="block font-semibold">{place.name}</strong>
                <span className="text-salvus-text-secondary">
                  {placeKind(place.category).label}, {place.distance_formatted}
                </span>
              </span>
              {place.provenance === 'SALVUS_VERIFIED' && <Badge variant="safe">Verified</Badge>}
              {place.provenance === 'SEEDED_DEMO' && <Badge variant="warning">[SIMULATION]</Badge>}
            </button>
          </li>
        ))}
      </ul>
      {isShort && (
        <p className="p-4 text-sm text-salvus-text-secondary">
          These are the nearest places. Choose a kind or search by name to see more.
        </p>
      )}
    </>
  )
}

export default PlaceList
