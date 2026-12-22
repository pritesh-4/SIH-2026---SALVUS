import { ArrowLeft, ExternalLink, Navigation, Phone } from 'lucide-react'
import { placeKind } from '../../lib/mapMarkers'
import { getProvenanceBadge, normalizeWebsiteUrl } from '../../services/placesService'
import { Badge, Button, LinkButton } from '../ui'

const Fact = ({ label, children }) =>
  children && (
    <div>
      <dt className="text-salvus-text-secondary">{label}</dt>
      <dd className="wrap-break-word">{children}</dd>
    </div>
  )

const describeRoute = (route) => {
  const meters = route.route_distance_m ?? route.distance_meters
  const seconds = route.route_duration_s ?? route.duration_seconds
  const isEstimate = route.isFallback || route.is_fallback
  const text = `${(meters / 1000).toFixed(1)} km, about ${Math.max(1, Math.round(seconds / 60))} min on foot.`
  return isEstimate ? `${text} This is a straight line, not a road.` : text
}

/** One place: how far, is it open, how to call it and how to get there. */
export const PlaceDetails = ({ place, route, routeStatus, onShowRoute, onClearRoute, onClose }) => {
  const badge = getProvenanceBadge(place.provenance)
  const shelter = place.safe_place_details
  const website = normalizeWebsiteUrl(place.website)
  return (
    <section aria-label={place.name} className="p-4">
      <button
        type="button"
        onClick={onClose}
        className="-ml-2 flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-salvus-text-secondary hover:bg-salvus-surface-hover"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All places
      </button>
      <h2 className="mt-1 text-h2 font-semibold wrap-break-word">{place.name}</h2>
      <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-salvus-text-secondary">
        {placeKind(place.category).label}, {place.distance_formatted}
        <Badge variant={badge.variant}>{badge.label.replace('✓ ', '')}</Badge>
      </p>
      {shelter?.is_safe === false && (
        <p className="mt-2 text-sm font-medium text-salvus-warning-text">
          {shelter.hazard_proximity_warning || 'This place is close to a hazard.'}
        </p>
      )}

      <p role="status" className="mt-3 text-sm font-medium empty:mt-0">
        {route && describeRoute(route)}
        {routeStatus === 'failed' && 'We couldn’t find the way. Try Google Maps.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {route ? (
          <Button onClick={onClearRoute}>Hide the way</Button>
        ) : (
          <Button
            variant="primary"
            loading={routeStatus === 'loading'}
            leftIcon={<Navigation className="h-4 w-4" aria-hidden="true" />}
            onClick={onShowRoute}
          >
            Show the way
          </Button>
        )}
        {place.phone && (
          <LinkButton href={`tel:${place.phone.replace(/[^0-9+]/g, '')}`} Icon={Phone}>
            Call
          </LinkButton>
        )}
        <LinkButton
          href={`https://www.google.com/maps/dir/?api=1&destination=${place.latitude},${place.longitude}`}
          Icon={ExternalLink}
        >
          Google Maps
        </LinkButton>
      </div>

      <dl className="mt-4 space-y-3 text-sm">
        {shelter && (
          <Fact label="Beds">
            {shelter.available_beds != null &&
              `${shelter.available_beds} of ${shelter.total_capacity} free`}
          </Fact>
        )}
        {shelter && <Fact label="Supplies">{shelter.supplies_status}</Fact>}
        <Fact label="Address">{place.address || place.city}</Fact>
        <Fact label="Hours">{place.opening_hours || 'Not known. Call before you go.'}</Fact>
        <Fact label="Phone">{place.phone}</Fact>
        <Fact label="Website">
          {website && (
            <a
              href={website}
              target="_blank"
              rel="noreferrer"
              className="text-salvus-info-text underline underline-offset-2"
            >
              {website}
            </a>
          )}
        </Fact>
        <Fact label="Has">{place.amenities.join(', ')}</Fact>
        <Fact label="Source">{place.source}</Fact>
      </dl>
    </section>
  )
}

export default PlaceDetails
