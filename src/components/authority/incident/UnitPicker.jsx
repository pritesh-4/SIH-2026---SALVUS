import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import {
  describeFit,
  formatKm,
  getCapabilityLabel,
} from '../../../features/authority/incidents/incidentUtils'
import { cn } from '../../../lib/utils'
import { Button, LoadingState } from '../../ui'

const describeTrip = (unit) =>
  [unit.eta_formatted, unit.distance_km != null && `${formatKm(unit.distance_km)} away`]
    .filter(Boolean)
    .join(', ')

/** Units that can take the incident, the best match first. Choosing one asks to confirm. */
export const UnitPicker = ({ units, isLoading, error, onChoose, onPreview, onRetry }) => {
  const [showOthers, setShowOthers] = useState(false)

  if (isLoading && !units.length) {
    return <LoadingState variant="skeleton" lines={4} label="Finding units" />
  }
  if (!units.length) {
    return (
      <div className="space-y-3 text-sm">
        <p>
          {error || 'No free unit fits this incident. Free one up under Units, then look again.'}
        </p>
        <Button variant="secondary" onClick={onRetry} loading={isLoading}>
          Look again
        </Button>
      </div>
    )
  }

  const best = units.find((unit) => unit.is_recommended) || units[0]
  const others = units.filter((unit) => unit.id !== best.id)

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-salvus-text-secondary">Best match</p>
        <p className="mt-0.5 text-base font-semibold">{best.unit_name}</p>
        <p className="text-sm tabular-nums">{describeTrip(best)}</p>
        <p className="mt-1 text-sm text-salvus-text-secondary">
          {describeFit(best) || getCapabilityLabel(best.capability)}
        </p>
      </div>
      <Button variant="primary" fullWidth onClick={() => onChoose(best)}>
        Send {best.unit_name}
      </Button>

      {others.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={showOthers}
            onClick={() => setShowOthers((open) => !open)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between text-left text-sm font-medium text-salvus-accent-text"
          >
            {showOthers ? 'Hide other units' : `Other units (${others.length})`}
            <ChevronDown
              className={cn('h-4 w-4 transition-transform', showOthers && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
          {showOthers && (
            <ul className="divide-y divide-salvus-border border-y border-salvus-border">
              {others.map((unit) => (
                <li key={unit.id} className="flex items-center gap-2 py-2">
                  <button
                    type="button"
                    onClick={() => onPreview(unit)}
                    className="min-w-0 flex-1 cursor-pointer rounded-lg py-1 text-left hover:bg-salvus-surface-hover"
                  >
                    <span className="block text-sm font-medium">{unit.unit_name}</span>
                    <span className="block text-sm tabular-nums text-salvus-text-secondary">
                      {getCapabilityLabel(unit.capability)}, {describeTrip(unit)}
                    </span>
                    <span className="sr-only">Show its route on the map</span>
                  </button>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-11 shrink-0"
                    aria-label={`Send ${unit.unit_name}`}
                    onClick={() => onChoose(unit)}
                  >
                    Send
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export default UnitPicker
