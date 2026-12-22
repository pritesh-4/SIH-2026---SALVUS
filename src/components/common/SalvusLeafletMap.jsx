import { useEffect, useRef } from 'react'
import L from 'leaflet'
import { LocateFixed, X } from 'lucide-react'
import {
  incidentIcon,
  incidentTone,
  pinHtml,
  placeKind,
  popupHtml,
  unitIcon,
} from '../../lib/mapMarkers'

/**
 * The one map of the app, used by the citizen and the authority portal.
 *
 * Marker and popup HTML comes from src/lib/mapMarkers.js, which escapes it.
 */

const DEFAULT_CENTER = [20.5937, 78.9629]
const DEFAULT_ZOOM = 5

const isPoint = (lat, lng) => typeof lat === 'number' && typeof lng === 'number'

const pinIcon = (size, options) =>
  L.divIcon({
    className: '',
    html: pinHtml(options),
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })

/** A popup with safe text and, when there is something to open, one button. */
const popup = (title, lines, action = null) => {
  const node = document.createElement('div')
  node.className = 'map-popup'
  node.innerHTML = popupHtml(title, lines)
  if (action) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = action.label
    button.onclick = action.onClick
    node.appendChild(button)
  }
  return node
}

// Shared defaults: a new one on every render would redraw the markers and close an open popup
const NONE = []
const ALL_LAYERS = {
  incidents: true,
  shelters: true,
  responders: true,
  routes: true,
  hazards: true,
  clusters: true,
  places: true,
}

export const SalvusLeafletMap = ({
  center = DEFAULT_CENTER,
  zoom = DEFAULT_ZOOM,
  incidents = NONE,
  selectedIncidentId = null,
  onSelectIncident = null,
  userLocation = null,
  recenterSignal = 0,
  onRecenter = null,
  showRecenterBtn = true,
  shelters = NONE,
  responders = NONE,
  hazards = NONE,
  clusters = NONE,
  places = NONE,
  selectedPlaceId = null,
  onSelectPlace = null,
  activeRoute = null, // { coordinates: [[lat, lon], ...], distanceKm, etaFormatted, status, isFallback, label, responderId }
  previewRoute = null, // { coordinates: [[lat, lon], ...], label, color }
  onClearRoute = null,
  showLayers = ALL_LAYERS,
  interactive = true,
  className = 'h-full w-full',
  autoFocusSelected = true,
  fitPoints = null, // [[lat, lng], ...] framed once, when the first points arrive
  fitSignal = 0, // raise it to frame fitPoints again
  pickedPoint = null, // { lat, lng } chosen in a form
  onPickPoint = null, // called with { lat, lng } when the map is tapped
  label = 'Map',
}) => {
  const mapContainerRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const markersGroupRef = useRef(null)
  const routesGroupRef = useRef(null)
  const userMarkerRef = useRef(null)
  const userInteractedRef = useRef(false)
  const prevRecenterSignalRef = useRef(recenterSignal)
  const lastFitRef = useRef(null)
  const fittedRouteRef = useRef(null)
  const focusedIncidentRef = useRef(null)

  // ---------------------------------------------------------------------------
  // 1. Initialize Map Instance & Viewport Observer
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const container = mapContainerRef.current
    if (!container) return
    if (mapInstanceRef.current) return

    // Clear any residual Leaflet identifier on the DOM container from rapid remounts
    if (container._leaflet_id) {
      delete container._leaflet_id
    }

    const initialCenter =
      userLocation &&
      typeof userLocation.latitude === 'number' &&
      typeof userLocation.longitude === 'number'
        ? [userLocation.latitude, userLocation.longitude]
        : center && typeof center[0] === 'number' && typeof center[1] === 'number'
          ? center
          : DEFAULT_CENTER

    const map = L.map(container, {
      center: initialCenter,
      zoom,
      zoomControl: interactive,
      dragging: interactive,
      scrollWheelZoom: interactive ? 'center' : false,
      doubleClickZoom: interactive,
      attributionControl: false,
    })

    // Listen for manual user interactions so we do not fight user panning
    map.on('dragstart', () => {
      userInteractedRef.current = true
    })
    map.on('zoomstart', (e) => {
      if (e.originalEvent) {
        userInteractedRef.current = true
      }
    })

    // The theme's tile filter hangs on this class (src/index.css)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      className: 'dark-tiles',
    }).addTo(map)

    L.control
      .attribution({ position: 'bottomright', prefix: false })
      .addAttribution('© OpenStreetMap contributors')
      .addTo(map)

    const routesGroup = L.layerGroup().addTo(map)
    const markersGroup = L.layerGroup().addTo(map)

    routesGroupRef.current = routesGroup
    markersGroupRef.current = markersGroup
    mapInstanceRef.current = map

    // Resize observer to ensure Leaflet renders correctly across layout adjustments
    const resizeObserver = new ResizeObserver(() => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize()
      }
    })
    resizeObserver.observe(container)

    return () => {
      resizeObserver.disconnect()
      map.remove()
      mapInstanceRef.current = null
      lastFitRef.current = null
      fittedRouteRef.current = null
      focusedIncidentRef.current = null
      markersGroupRef.current = null
      routesGroupRef.current = null
      if (container && container._leaflet_id) {
        delete container._leaflet_id
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------------------------------------------------------------------------
  // 2. Smooth Recenter Handler (Signals & User Requests)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const map = mapInstanceRef.current
    if (!map) return

    // Recenter triggered programmatically
    if (recenterSignal !== prevRecenterSignalRef.current) {
      prevRecenterSignalRef.current = recenterSignal
      userInteractedRef.current = false

      if (
        userLocation &&
        typeof userLocation.latitude === 'number' &&
        typeof userLocation.longitude === 'number'
      ) {
        map.flyTo([userLocation.latitude, userLocation.longitude], Math.max(map.getZoom(), 14), {
          animate: true,
          duration: 0.6,
        })
        return
      }

      if (center && typeof center[0] === 'number' && typeof center[1] === 'number') {
        map.flyTo(center, Math.max(map.getZoom(), 14), {
          animate: true,
          duration: 0.6,
        })
      }
    }
  }, [recenterSignal, userLocation, center])

  // Center/Pan Camera on Target Coordinates when not actively panned by user
  const centerLat = center && typeof center[0] === 'number' ? center[0] : null
  const centerLng = center && typeof center[1] === 'number' ? center[1] : null

  useEffect(() => {
    const map = mapInstanceRef.current
    if (!map || (userInteractedRef.current && !selectedPlaceId)) return

    if (centerLat != null && centerLng != null && !activeRoute?.coordinates?.length) {
      map.invalidateSize({ animate: false }) // The map may have been hidden behind a list
      map.panTo([centerLat, centerLng], { animate: true, duration: 0.5 })
    }
  }, [centerLat, centerLng, activeRoute, selectedPlaceId])

  // Frame all points once, so the first look shows the whole situation, and again when asked
  useEffect(() => {
    const map = mapInstanceRef.current
    if (!map || lastFitRef.current === fitSignal || !fitPoints?.length) return
    const isFirstLook = lastFitRef.current === null
    lastFitRef.current = fitSignal
    if (isFirstLook && (selectedIncidentId || userInteractedRef.current)) return
    map.fitBounds(L.latLngBounds(fitPoints), { padding: [48, 48], maxZoom: 14, animate: false })
  }, [fitPoints, fitSignal, selectedIncidentId])

  // ---------------------------------------------------------------------------
  // 3. Render Tactical Route Polylines (Active & Preview)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const map = mapInstanceRef.current
    const routeGroup = routesGroupRef.current
    if (!map || !routeGroup) return

    routeGroup.clearLayers()

    if (!showLayers.routes) return

    const line = (coords, options) =>
      routeGroup.addLayer(L.polyline(coords, { lineCap: 'round', lineJoin: 'round', ...options }))

    const previewCoords = previewRoute?.coordinates || previewRoute?.geometry
    if (Array.isArray(previewCoords) && previewCoords.length >= 2) {
      line(previewCoords, { className: 'map-route', weight: 3, opacity: 0.6, dashArray: '5, 7' })
    }

    const coords = activeRoute?.coordinates || activeRoute?.geometry
    if (!Array.isArray(coords) || coords.length < 2) {
      fittedRouteRef.current = null
      return
    }

    // A dashed line means a straight-line estimate, not a road route
    const isEstimate = activeRoute.isFallback || activeRoute.is_fallback
    line(coords, { className: 'map-route-casing', weight: 8, opacity: 0.9 })
    line(coords, {
      className: 'map-route',
      weight: 4,
      opacity: 1,
      dashArray: isEstimate ? '7, 8' : undefined,
    })

    // Frame a new route once. Later updates of the same one must not fight the user's panning
    const routeKey = activeRoute.responderId || activeRoute.label || 'route'
    if (fittedRouteRef.current !== routeKey) {
      fittedRouteRef.current = routeKey
      map.fitBounds(L.latLngBounds(coords), { padding: [55, 55], maxZoom: 15, animate: true })
    }
  }, [activeRoute, previewRoute, showLayers.routes])

  // ---------------------------------------------------------------------------
  // 4. Render User Location Marker (Browser GPS vs Landmark Fallback)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const map = mapInstanceRef.current
    if (!map) return

    if (userMarkerRef.current) {
      userMarkerRef.current.remove()
      userMarkerRef.current = null
    }

    if (
      userLocation &&
      typeof userLocation.latitude === 'number' &&
      typeof userLocation.longitude === 'number'
    ) {
      const userGroup = L.layerGroup()
      const isLandmark = userLocation.source === 'LANDMARK' || userLocation.isFallback
      const rawAccuracy = userLocation.accuracy ?? userLocation.accuracyM ?? null
      const accuracyLabel = userLocation.accuracyLabel || (isLandmark ? 'Approximate' : null)

      const userIcon = L.divIcon({
        className: '',
        html: `<div class="map-you${isLandmark ? ' map-you-approximate' : ''}"></div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      })

      const marker = L.marker([userLocation.latitude, userLocation.longitude], {
        icon: userIcon,
        zIndexOffset: 1000,
        title: isLandmark ? 'Approximate location' : 'Your location',
      }).bindPopup(
        popup(isLandmark ? 'Approximate location' : 'Your location', [
          userLocation.landmarkName || userLocation.address,
          accuracyLabel,
        ])
      )

      userGroup.addLayer(marker)

      // Only draw accuracy circle for real browser GPS with reasonable precision
      if (!isLandmark && rawAccuracy && rawAccuracy < 800) {
        const accuracyCircle = L.circle([userLocation.latitude, userLocation.longitude], {
          radius: rawAccuracy,
          className: 'map-accuracy',
          fillOpacity: 0.1,
          weight: 1,
        })
        userGroup.addLayer(accuracyCircle)
      }

      userGroup.addTo(map)
      userMarkerRef.current = userGroup
    }
  }, [userLocation])

  // ---------------------------------------------------------------------------
  // 5. Render Tactical Layer Markers (with Visual Recession when Route is Active)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const map = mapInstanceRef.current
    const group = markersGroupRef.current
    if (!map || !group) return

    group.clearLayers()

    // With a route on screen everything that is not part of it steps back
    const isRouteActive = Boolean(activeRoute?.coordinates?.length)

    if (showLayers.hazards !== false) {
      hazards.forEach((hazard) => {
        if (!isPoint(hazard.latitude, hazard.longitude)) return
        const isCritical = hazard.severity === 'CRITICAL'
        group.addLayer(
          L.circle([hazard.latitude, hazard.longitude], {
            radius: (hazard.affected_radius_km || 2) * 1000,
            className: isCritical ? 'map-hazard map-hazard-critical' : 'map-hazard',
            weight: 1.5,
            opacity: isRouteActive ? 0.4 : 0.8,
            fillOpacity: isRouteActive ? 0.04 : 0.1,
            dashArray: isCritical ? undefined : '4, 6',
          }).bindPopup(
            popup(hazard.title, [
              hazard.description,
              hazard.affected_radius_km && `Reaches about ${hazard.affected_radius_km} km`,
              hazard.source && `Source: ${hazard.source}`,
            ])
          )
        )
      })
    }

    if (showLayers.clusters !== false) {
      clusters.forEach((cluster) => {
        if (!isPoint(cluster.centroid_lat, cluster.centroid_lon)) return
        const title = `${cluster.incident_count} reports close together`
        group.addLayer(
          L.marker([cluster.centroid_lat, cluster.centroid_lon], {
            icon: L.divIcon({
              className: '',
              html: `<span class="map-chip">${Number(cluster.incident_count)} reports</span>`,
              iconSize: [84, 26],
              iconAnchor: [42, 42],
            }),
            zIndexOffset: 150,
            title,
          }).bindPopup(
            popup(title, [
              cluster.cluster_name,
              cluster.critical_count > 0 && `${cluster.critical_count} critical`,
              `Within ${cluster.radius_km} km`,
            ])
          )
        )
      })
    }

    if (showLayers.shelters !== false) {
      shelters.forEach((shelter) => {
        if (!isPoint(shelter.lat, shelter.lng)) return
        const isUnsafe =
          shelter.safety_status === 'HAZARD_PROXIMITY_WARNING' || shelter.is_safe === false
        group.addLayer(
          L.marker([shelter.lat, shelter.lng], {
            icon: pinIcon(28, {
              icon: 'shelter',
              tone: isUnsafe ? 'critical' : 'safe',
              square: true,
              dim: isRouteActive,
            }),
            title: `Shelter: ${shelter.name || 'unnamed'}`,
          }).bindPopup(
            popup(shelter.name || 'Shelter', [
              shelter.address,
              shelter.capacity,
              isUnsafe && 'Close to a hazard. Check before sending people here.',
            ])
          )
        )
      })
    }

    if (showLayers.responders !== false) {
      responders.forEach((unit) => {
        if (!isPoint(unit.lat, unit.lng)) return
        const isOnRoute = Boolean(activeRoute?.responderId) && unit.id === activeRoute.responderId
        group.addLayer(
          L.marker([unit.lat, unit.lng], {
            icon: pinIcon(isOnRoute ? 34 : 28, {
              icon: unitIcon(unit.capability),
              tone: unit.status === 'OFFLINE' ? 'neutral' : 'accent',
              square: true,
              selected: isOnRoute,
              dim: isRouteActive && !isOnRoute,
            }),
            zIndexOffset: isOnRoute ? 700 : 300,
            title: `Unit: ${unit.name || 'unnamed'}`,
          }).bindPopup(popup(unit.name || 'Rescue unit', [unit.vessel]))
        )
      })
    }

    if (showLayers.incidents !== false) {
      incidents.forEach((incident) => {
        if (!isPoint(incident.latitude, incident.longitude)) return
        const isSelected = incident.id === selectedIncidentId
        const name = `${incident.is_sos ? 'SOS' : 'Report'} ${incident.ticket_id || ''}`.trim()
        const marker = L.marker([incident.latitude, incident.longitude], {
          icon: pinIcon(isSelected ? 38 : 30, {
            icon: incidentIcon(incident),
            tone: incidentTone(incident),
            selected: isSelected,
            dim: isRouteActive && !isSelected,
          }),
          zIndexOffset: isSelected ? 600 : 400,
          title: name,
        })
        // Where a report can be opened, one tap opens it. A popup would only be in the way
        if (onSelectIncident) marker.on('click', () => onSelectIncident(incident))
        else marker.bindPopup(popup(name, [incident.description]))
        group.addLayer(marker)
      })
    }

    if (showLayers.places !== false) {
      places.forEach((place) => {
        if (!isPoint(place.latitude, place.longitude)) return
        const isSelected = place.id === selectedPlaceId
        const isVerified = place.provenance === 'SALVUS_VERIFIED' || place.verified === true
        const kind = placeKind(place.category)
        const marker = L.marker([place.latitude, place.longitude], {
          icon: pinIcon(isSelected ? 36 : 28, {
            icon: kind.icon,
            tone: kind.icon === 'shelter' ? 'safe' : 'neutral',
            square: true,
            selected: isSelected,
            dim: isRouteActive && !isSelected,
          }),
          zIndexOffset: isSelected ? 500 : isVerified ? 250 : 200,
          title: `${kind.label}: ${place.name || 'unnamed'}`,
        })
        marker.bindPopup(
          popup(
            place.name || kind.label,
            [
              `${kind.label}, ${isVerified ? 'checked by Salvus' : 'from map data'}`,
              place.address,
              place.distance_formatted,
            ],
            onSelectPlace && !isSelected
              ? {
                  label: 'Show details',
                  onClick: () => {
                    onSelectPlace(place)
                    map.closePopup()
                  },
                }
              : null
          )
        )
        marker.on('click', () => onSelectPlace?.(place))
        group.addLayer(marker)
      })
    }
  }, [
    incidents,
    selectedIncidentId,
    shelters,
    responders,
    hazards,
    clusters,
    places,
    selectedPlaceId,
    showLayers,
    onSelectIncident,
    onSelectPlace,
    activeRoute,
  ])

  // ---------------------------------------------------------------------------
  // 6. Choosing a point, for forms
  // ---------------------------------------------------------------------------
  const onPickPointRef = useRef(onPickPoint)
  useEffect(() => {
    onPickPointRef.current = onPickPoint
  }, [onPickPoint])
  useEffect(() => {
    // The map must not slide away under the finger that just chose a point
    mapInstanceRef.current?.on('click', ({ latlng }) => {
      if (!onPickPointRef.current) return
      userInteractedRef.current = true
      onPickPointRef.current(latlng)
    })
  }, [])

  const pickedLat = pickedPoint?.lat ?? null
  const pickedLng = pickedPoint?.lng ?? null
  useEffect(() => {
    const map = mapInstanceRef.current
    if (!map || pickedLat === null || pickedLng === null) return
    const marker = L.marker([pickedLat, pickedLng], {
      icon: pinIcon(32, { icon: 'place', tone: 'accent', selected: true }),
      title: 'Chosen position',
    }).addTo(map)
    return () => marker.remove()
  }, [pickedLat, pickedLng])

  // ---------------------------------------------------------------------------
  // 7. Auto Focus Selected Incident
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!selectedIncidentId) focusedIncidentRef.current = null
    // Once per selection: a live update must not pull the map back
    if (!autoFocusSelected || !selectedIncidentId) return
    if (focusedIncidentRef.current === selectedIncidentId) return
    const map = mapInstanceRef.current
    if (!map) return

    const selected = incidents.find((i) => i.id === selectedIncidentId)
    if (
      selected &&
      typeof selected.latitude === 'number' &&
      typeof selected.longitude === 'number'
    ) {
      focusedIncidentRef.current = selectedIncidentId
      map.setView([selected.latitude, selected.longitude], Math.max(map.getZoom(), 14), {
        animate: true,
        duration: 0.4,
      })
    }
  }, [selectedIncidentId, autoFocusSelected, incidents])

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div ref={mapContainerRef} role="region" aria-label={label} className="h-full w-full" />

      {activeRoute && onClearRoute && (
        <div className="absolute bottom-3 left-3 z-[400] flex max-w-[calc(100%-1.5rem)] items-center gap-3 rounded-xl border border-salvus-border bg-salvus-surface py-1 pl-4 pr-1 text-sm text-salvus-text-primary shadow-md">
          <span className="min-w-0 truncate">
            <strong className="font-semibold tabular-nums">
              {activeRoute.etaFormatted || activeRoute.eta_formatted || 'Time not known'}
            </strong>
            {(activeRoute.distanceKm ?? activeRoute.distance_km) != null &&
              `, ${activeRoute.distanceKm ?? activeRoute.distance_km} km`}
            {(activeRoute.isFallback || activeRoute.is_fallback) && ' (straight-line estimate)'}
          </span>
          <button
            type="button"
            onClick={onClearRoute}
            aria-label="Clear route"
            className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-lg text-salvus-text-secondary hover:bg-salvus-surface-hover"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}

      {showRecenterBtn && userLocation && typeof userLocation.latitude === 'number' && (
        <button
          type="button"
          onClick={() => {
            userInteractedRef.current = false
            if (mapInstanceRef.current && userLocation?.latitude && userLocation?.longitude) {
              mapInstanceRef.current.flyTo(
                [userLocation.latitude, userLocation.longitude],
                Math.max(mapInstanceRef.current.getZoom(), 14),
                { animate: true, duration: 0.6 }
              )
            }
            if (onRecenter) onRecenter()
          }}
          className="absolute right-3 top-3 z-[400] flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-salvus-border bg-salvus-surface px-3 text-sm font-medium text-salvus-text-primary shadow-md hover:bg-salvus-surface-hover"
        >
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          My location
        </button>
      )}
    </div>
  )
}

export default SalvusLeafletMap
