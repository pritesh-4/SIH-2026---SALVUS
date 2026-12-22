import { useMemo, useState } from 'react'
import { ChevronDown, House, Layers, Maximize, Siren, TriangleAlert, Truck } from 'lucide-react'
import { TERMINAL_STATUSES } from '../../lib/stateMachine'
import { cn } from '../../lib/utils'
import { SalvusLeafletMap } from '../common/SalvusLeafletMap'
import { Checkbox } from '../ui'

const LAYERS = [
  { key: 'incidents', label: 'Incidents', Icon: Siren, pin: 'map-pin-critical' },
  { key: 'responders', label: 'Units', Icon: Truck, pin: 'map-pin-square map-pin-accent' },
  { key: 'shelters', label: 'Shelters', Icon: House, pin: 'map-pin-square map-pin-safe' },
  { key: 'hazards', label: 'Hazard areas', Icon: TriangleAlert, pin: 'map-pin-warning' },
  { key: 'clusters', label: 'Groups of reports' },
]

const ALL_ON = { ...Object.fromEntries(LAYERS.map(({ key }) => [key, true])), routes: true }

const MAP_BUTTON =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-salvus-border bg-salvus-surface px-3 text-sm font-medium text-salvus-text-primary shadow-md hover:bg-salvus-surface-hover'

/** The authority map: every open incident, the units and shelters, and the current route. */
export const AuthorityMap = ({
  incidents = [],
  units = [],
  shelters = [],
  hazards = [],
  clusters = [],
  selectedIncident = null,
  route = null,
  onSelectIncident,
}) => {
  const [layers, setLayers] = useState(ALL_ON)
  const [showLayers, setShowLayers] = useState(false)
  const [fitSignal, setFitSignal] = useState(0)

  // Closed incidents leave the map, unless one of them is open in the details
  const shown = useMemo(
    () =>
      incidents.filter(
        (incident) =>
          !TERMINAL_STATUSES.has(incident.status) || incident.id === selectedIncident?.id
      ),
    [incidents, selectedIncident]
  )
  const fitPoints = useMemo(() => {
    const located = shown.filter((i) => i.latitude != null && i.longitude != null)
    return located.length
      ? located.map((i) => [i.latitude, i.longitude])
      : units.map((unit) => [unit.lat, unit.lng])
  }, [shown, units])

  return (
    <div className="relative isolate h-full w-full">
      <SalvusLeafletMap
        label="Map of incidents. The list holds the same incidents."
        center={null}
        incidents={shown}
        responders={units}
        shelters={shelters}
        hazards={hazards}
        clusters={clusters}
        selectedIncidentId={selectedIncident?.id}
        onSelectIncident={onSelectIncident}
        activeRoute={route}
        fitPoints={fitPoints}
        fitSignal={fitSignal}
        showLayers={layers}
        className="h-full w-full"
      />
      <div className="absolute right-3 top-3 z-[400] flex flex-col items-end gap-2">
        <button
          type="button"
          aria-expanded={showLayers}
          onClick={() => setShowLayers((open) => !open)}
          className={MAP_BUTTON}
        >
          <Layers className="h-4 w-4" aria-hidden="true" />
          Layers
          <ChevronDown
            className={cn('h-4 w-4 transition-transform', showLayers && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
        {showLayers && (
          <fieldset className="w-56 rounded-xl border border-salvus-border bg-salvus-surface p-2 shadow-md">
            <legend className="sr-only">Shown on the map</legend>
            {LAYERS.map(({ key, label, Icon, pin }) => (
              <div key={key} className="flex min-h-11 items-center gap-2 px-2">
                <Checkbox
                  id={`layer-${key}`}
                  label={label}
                  checked={layers[key]}
                  onChange={(event) =>
                    setLayers((current) => ({ ...current, [key]: event.target.checked }))
                  }
                />
                {Icon && (
                  <span aria-hidden="true" className="ml-auto h-6 w-6">
                    <span className={cn('map-pin', pin)}>
                      <Icon />
                    </span>
                  </span>
                )}
              </div>
            ))}
          </fieldset>
        )}
        {!showLayers && (
          <button
            type="button"
            onClick={() => setFitSignal((signal) => signal + 1)}
            className={MAP_BUTTON}
          >
            <Maximize className="h-4 w-4" aria-hidden="true" />
            Show all
          </button>
        )}
      </div>
    </div>
  )
}

export default AuthorityMap
