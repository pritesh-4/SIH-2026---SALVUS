import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { List, Map as MapIcon, Search } from 'lucide-react'
import { LocationChooser } from '../components/citizen/LocationBar'
import { PlaceDetails } from '../components/citizen/PlaceDetails'
import { PlaceList } from '../components/citizen/PlaceList'
import { SalvusLeafletMap } from '../components/common/SalvusLeafletMap'
import { Alert, Button, Input } from '../components/ui'
import { useNearbyPlaces } from '../features/citizen/map/useNearbyPlaces'
import { useLocation } from '../hooks/useLocation'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { cn } from '../lib/utils'
import { matchesCategoryFilter, sortPlacesForCategory } from '../services/placesService'

const NEAREST = 40 // Without a filter, a city has hundreds of pins on top of each other
const KINDS = [
  { id: 'all', label: 'All' },
  { id: 'shelter', label: 'Shelters', silent: 'safe_place' },
  { id: 'hospital', label: 'Hospitals', silent: 'hospital' },
  { id: 'pharmacy', label: 'Pharmacies', silent: 'pharmacy' },
  { id: 'police', label: 'Police', silent: 'police' },
  { id: 'fire_station', label: 'Fire', silent: 'fire_station' },
]

const CitizenMap = () => {
  const [params, setParams] = useSearchParams()
  const { location, recenterSignal, recenterMap } = useLocation()
  const nearby = useNearbyPlaces()
  const { places, silent, status, route, showRoute, clearRoute } = nearby
  const isWide = useMediaQuery('(min-width: 64rem)')
  const [showsList, setShowsList] = useState(false) // Phone only: a wide screen shows both
  const [query, setQuery] = useState('')

  const kind = KINDS.find(({ id }) => id === params.get('kind')) || KINDS[0]
  const selectedId = params.get('place') || params.get('shelterId')
  const selected = places.find(({ id }) => id === selectedId || id === `salvus-${selectedId}`)
  const isMissing = Boolean(selectedId) && status === 'ready' && !selected

  const setParam = (changes) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('shelterId')
        next.delete('action')
        for (const [name, value] of Object.entries(changes)) {
          if (value) next.set(name, value)
          else next.delete(name)
        }
        return next
      },
      { replace: true }
    )

  const select = (place) => {
    if (route?.placeId !== place?.id) clearRoute()
    setParam({ place: place?.id })
    if (place) setShowsList(false)
  }

  // "Show the way" on Home opens this page with the route already asked for
  const hasRoutedRef = useRef(false)
  useEffect(() => {
    if (params.get('action') !== 'route' || !selected || hasRoutedRef.current) return
    hasRoutedRef.current = true
    showRoute(selected)
  }, [params, selected, showRoute])

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase()
    return sortPlacesForCategory(
      places.filter(
        (place) =>
          matchesCategoryFilter(place, kind.id) &&
          (!words || `${place.name} ${place.address || ''}`.toLowerCase().includes(words))
      ),
      kind.id
    )
  }, [places, kind, query])

  const isShort = !query.trim() && kind.id === 'all' && matches.length > NEAREST
  const shown = useMemo(() => {
    if (!isShort) return matches
    const nearest = matches.map((place) => place.distance_meters ?? Infinity).sort((a, b) => a - b)[
      NEAREST - 1
    ]
    return matches.filter(
      (place) =>
        place.distance_meters <= nearest ||
        place.provenance === 'SALVUS_VERIFIED' ||
        place.id === selected?.id
    )
  }, [isShort, matches, selected?.id])
  const isList = showsList && !isWide
  const hasLocation = location.latitude != null

  const details = selected && (
    <PlaceDetails
      place={selected}
      route={route?.placeId === selected.id ? route : null}
      routeStatus={nearby.routeStatus}
      onShowRoute={() => showRoute(selected)}
      onClearRoute={clearRoute}
      onClose={() => select(null)}
    />
  )
  const list = (
    <PlaceList
      places={shown}
      status={status}
      isShort={isShort}
      isSilent={silent.includes(kind.silent)}
      onSelect={select}
      onRetry={nearby.reload}
    />
  )

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <h1 className="sr-only">Map of help near you</h1>
      <div className="flex shrink-0 flex-col border-salvus-border bg-salvus-surface max-lg:border-b lg:w-96 lg:border-r">
        {hasLocation ? (
          <div className="space-y-2 p-3">
            <div className="flex gap-2">
              <label className="relative flex-1">
                <span className="sr-only">Search places by name</span>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-salvus-text-secondary"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search by name"
                  className="pl-9"
                />
              </label>
              {!isWide && (
                <Button
                  leftIcon={
                    isList ? (
                      <MapIcon className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <List className="h-4 w-4" aria-hidden="true" />
                    )
                  }
                  onClick={() => setShowsList(!showsList)}
                >
                  {isList ? 'Map' : 'List'}
                </Button>
              )}
            </div>
            <div
              role="group"
              aria-label="Kind of place"
              className="-mx-3 flex gap-2 overflow-x-auto px-3 py-1 [scrollbar-width:none] lg:flex-wrap"
            >
              {KINDS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={kind.id === id}
                  onClick={() => setParam({ kind: id === 'all' ? null : id })}
                  className={cn(
                    'min-h-11 shrink-0 cursor-pointer rounded-lg border px-3 text-sm font-medium transition-colors duration-150',
                    kind.id === id
                      ? 'border-salvus-accent bg-salvus-accent-bg text-salvus-accent-text'
                      : 'border-salvus-border hover:bg-salvus-surface-hover'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {status === 'stale' && (
              <p role="status" className="text-sm text-salvus-warning-text">
                These places may be out of date.{' '}
                <button
                  type="button"
                  onClick={nearby.reload}
                  className="min-h-11 cursor-pointer font-semibold underline underline-offset-2"
                >
                  Load again
                </button>
              </p>
            )}
            {isMissing && (
              <Alert variant="warning" title="That place is not in this list">
                It may be closed or more than 10 km away.
              </Alert>
            )}
          </div>
        ) : (
          <div className="p-4">
            <h2 className="mb-1 text-h3 font-semibold">Where are you?</h2>
            <p className="mb-3 text-sm text-salvus-text-secondary">
              We show shelters, hospitals and police within 10 km of you.
            </p>
            <LocationChooser />
          </div>
        )}
        {isWide && hasLocation && (
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-salvus-border">
            {details || list}
          </div>
        )}
      </div>

      {isList && <div className="min-h-0 flex-1 overflow-y-auto bg-salvus-surface">{list}</div>}
      <div className={cn('isolate min-h-0 flex-1', isList && 'hidden')}>
        <SalvusLeafletMap
          label="Map of help near you. The same places are in the list."
          userLocation={hasLocation ? location : null}
          fitPoints={hasLocation ? [[location.latitude, location.longitude]] : null}
          center={selected ? [selected.latitude, selected.longitude] : undefined}
          places={shown}
          hazards={nearby.hazards}
          selectedPlaceId={selected?.id}
          onSelectPlace={select}
          activeRoute={route}
          onClearRoute={clearRoute}
          recenterSignal={recenterSignal}
          onRecenter={recenterMap}
          showRecenterBtn={hasLocation}
        />
      </div>
      {!isWide && !isList && details && (
        <div className="max-h-[45%] shrink-0 overflow-y-auto border-t border-salvus-border bg-salvus-surface">
          {details}
        </div>
      )}
    </div>
  )
}

export default CitizenMap
