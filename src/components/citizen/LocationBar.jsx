import { useId, useState } from 'react'
import { LocateFixed, MapPin } from 'lucide-react'
import { useAreaName } from '../../features/citizen/useAreaName'
import { useLocation } from '../../hooks/useLocation'
import { accuracyWords } from '../../lib/accuracyWords'
import { LANDMARKS } from '../../lib/location'
import { Button, Select } from '../ui'

/** Two ways to say where you are. Reading the GPS always takes a tap. */
export const LocationChooser = ({ onChosen = null }) => {
  const id = useId()
  const { isAcquiring, error, requestLocation, selectLandmark } = useLocation()
  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end sm:gap-3">
        <Button
          variant="primary"
          loading={isAcquiring}
          leftIcon={<LocateFixed className="h-4 w-4" aria-hidden="true" />}
          onClick={async () => {
            const result = await requestLocation({ timeout: 8000 })
            if (result?.latitude != null) onChosen?.()
          }}
        >
          {isAcquiring ? 'Finding you…' : 'Use my location'}
        </Button>
        <div className="min-w-0 sm:flex-[1_1_12rem] sm:max-w-72">
          <label htmlFor={id} className="mb-1 block text-sm text-salvus-text-secondary">
            Or choose a place near you
          </label>
          <Select
            id={id}
            value=""
            onChange={(event) => {
              selectLandmark(event.target.value)
              onChosen?.()
            }}
          >
            <option value="" disabled>
              Choose…
            </option>
            {LANDMARKS.map(({ name }) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {error && !isAcquiring && (
        <p role="alert" className="mt-2 text-sm text-salvus-critical-text">
          We couldn’t read your location. Allow it in your browser, or choose a place.
        </p>
      )}
    </div>
  )
}

/** Where the page thinks you are, how sure it is, and a way to change it. */
export const LocationBar = () => {
  const { location } = useLocation()
  const name = useAreaName(location)
  const [isChanging, setIsChanging] = useState(false)

  if (!name) return <LocationChooser />
  return (
    <div>
      <div className="flex items-center gap-2">
        <MapPin className="h-5 w-5 shrink-0 text-salvus-text-secondary" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm">
          <strong className="block truncate font-semibold">{name}</strong>
          <span className="text-salvus-text-secondary">{accuracyWords(location)}</span>
        </p>
        <Button
          variant="quiet"
          aria-expanded={isChanging}
          onClick={() => setIsChanging(!isChanging)}
        >
          {isChanging ? 'Close' : 'Change'}
        </Button>
      </div>
      {isChanging && (
        <div className="mt-3">
          <LocationChooser onChosen={() => setIsChanging(false)} />
        </div>
      )}
    </div>
  )
}

export default LocationBar
