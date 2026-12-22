import { useId } from 'react'
import { LANDMARKS } from '../../lib/location'
import { SalvusLeafletMap } from '../common/SalvusLeafletMap'
import { Select } from '../ui'

/**
 * Pick a position by hand: tap the map, or choose a known place from the list.
 * `value` and `onChange` use { latitude, longitude, name }.
 */
export const PointPicker = ({ value, startAt = null, onChange }) => {
  const id = useId()
  const center = value || startAt
  return (
    <div className="space-y-3">
      <div className="isolate h-56 overflow-hidden rounded-xl border border-salvus-border">
        <SalvusLeafletMap
          label="Map to choose the position. You can also use the list below."
          center={center ? [center.latitude, center.longitude] : undefined}
          zoom={center ? 14 : 12}
          pickedPoint={value ? { lat: value.latitude, lng: value.longitude } : null}
          onPickPoint={({ lat, lng }) => onChange({ latitude: lat, longitude: lng, name: null })}
          showRecenterBtn={false}
        />
      </div>
      <div>
        <label htmlFor={id} className="mb-1 block text-sm text-salvus-text-secondary">
          Tap the map, or choose a place near you
        </label>
        <Select
          id={id}
          value={value?.name || ''}
          onChange={(event) =>
            onChange(LANDMARKS.find(({ name }) => name === event.target.value) || null)
          }
        >
          <option value="">Choose…</option>
          {LANDMARKS.map(({ name }) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      </div>
    </div>
  )
}

export default PointPicker
