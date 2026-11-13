import { Radio, MapPin, Droplets, Wind, Zap, Shield, Clock, Loader2 } from 'lucide-react'
import { Badge } from '../ui/Badge'
import { WeatherIcon } from '../ui/WeatherIcon'
import { formatRelativeFreshness } from '../../services/locationIntelligenceService'

/**
 * LocalConditionsBar Component
 *
 * Persistent situational intelligence strip displaying verified local environmental metrics.
 * Designed with instrument precision: calm neutral surfaces, tabular figures, and quiet chrome.
 */
export const LocalConditionsBar = ({
  weather,
  location,
  isLoading = false,
  isLocationOff = false,
  activeWarningsCount = 0,
  onRequestLocation,
  onSelectLandmark,
  landmarks = [],
  isAcquiring = false,
}) => {
  const current = weather?.current
  const freshness = weather?.freshness || 'LIVE'
  const observedAt = weather?.observedAt || current?.observed_at
  const status = weather?.status || 'AVAILABLE'
  const isStaleOrDegraded = status === 'DEGRADED' || freshness === 'STALE'
  const isUnavailable = status === 'FAILED' || freshness === 'UNAVAILABLE' || !current

  const locationLabel =
    location?.address ||
    (location?.landmarkName ? `${location.landmarkName} (approx)` : null) ||
    (typeof location?.latitude === 'number'
      ? `${location.latitude.toFixed(3)}°, ${location.longitude.toFixed(3)}°`
      : 'Device coordinates')

  return (
    <section
      aria-label="Local environmental conditions"
      className="mb-6 rounded-2xl bg-salvus-surface border border-salvus-border overflow-hidden"
    >
      {/* Top Header Strip: Location, Freshness & Telemetry Source */}
      <div className="px-5 py-2.5 bg-salvus-surface-elevated/60 border-b border-salvus-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="font-medium text-salvus-text-muted flex items-center gap-1.5">
            <Radio size={14} strokeWidth={1.5} className="text-salvus-text-secondary" />
            <span>Local conditions</span>
          </span>
          <span className="h-1 w-1 rounded-full bg-salvus-border-strong hidden sm:inline-block" />
          <span className="font-medium text-salvus-text-primary flex items-center gap-1.5 truncate max-w-[280px] sm:max-w-md">
            <MapPin size={13} strokeWidth={1.5} className="text-salvus-text-muted shrink-0" />
            <span className="truncate">{locationLabel}</span>
          </span>
          {location?.isFallback && (
            <Badge variant="neutral" size="sm">
              Landmark fallback
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0 text-salvus-text-muted text-xs">
          {/* Freshness & Status Dot */}
          <div className="flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                isUnavailable
                  ? 'bg-rose-500'
                  : isStaleOrDegraded
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
            />
            <span className="font-mono text-salvus-text-secondary tabular-nums">
              {isUnavailable
                ? 'Weather offline'
                : observedAt
                  ? formatRelativeFreshness(observedAt, 'Observed')
                  : 'Live telemetry'}
            </span>
          </div>

          <span className="h-1 w-1 rounded-full bg-salvus-border-strong" />
          <span className="truncate hidden md:inline text-salvus-text-muted font-mono">
            Open-Meteo
          </span>
        </div>
      </div>

      {/* Main Conditions Dashboard */}
      {isLocationOff && !location?.latitude ? (
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-salvus-muted/30">
          <div>
            <span className="text-xs font-medium text-salvus-warning block mb-1">
              Location required
            </span>
            <h3 className="text-sm font-semibold text-salvus-text-primary">
              Location access is disabled
            </h3>
            <p className="text-xs text-salvus-text-secondary mt-1 max-w-lg leading-relaxed">
              Enable GPS or select a nearby landmark to retrieve verified local weather, rainfall,
              and hazard intelligence.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={onRequestLocation}
              disabled={isAcquiring}
              className="h-9 px-4 rounded-lg bg-salvus-surface-elevated hover:bg-salvus-surface-hover border border-salvus-border text-salvus-text-primary text-xs font-medium transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isAcquiring ? (
                <Loader2
                  size={14}
                  strokeWidth={1.5}
                  className="animate-spin text-salvus-text-secondary"
                />
              ) : (
                <MapPin size={14} strokeWidth={1.5} className="text-salvus-text-secondary" />
              )}
              <span>{isAcquiring ? 'Acquiring coordinates…' : 'Use current location'}</span>
            </button>

            {landmarks.length > 0 && (
              <select
                aria-label="Choose location manually"
                onChange={(e) =>
                  e.target.value && onSelectLandmark && onSelectLandmark(e.target.value)
                }
                defaultValue=""
                className="h-9 bg-salvus-surface border border-salvus-border text-salvus-text-primary text-xs rounded-lg px-3 focus:outline-none focus:border-salvus-border-strong cursor-pointer"
              >
                <option value="" disabled>
                  Select landmark…
                </option>
                {landmarks.map((lm) => (
                  <option key={lm.name} value={lm.name}>
                    {lm.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      ) : isLoading && !current ? (
        <div className="p-8 text-center flex items-center justify-center gap-2 text-xs text-salvus-text-secondary">
          <Loader2 size={16} strokeWidth={1.5} className="animate-spin text-salvus-text-muted" />
          <span>Reading meteorological telemetry…</span>
        </div>
      ) : isUnavailable ? (
        <div className="p-5 flex items-center justify-between gap-3 text-xs text-salvus-text-secondary">
          <div className="flex items-center gap-2">
            <Radio size={16} strokeWidth={1.5} className="text-salvus-text-muted" />
            <span>
              Local weather telemetry reconnecting. Active disaster feeds remain monitored.
            </span>
          </div>
          <Badge variant="neutral" size="sm">
            Unavailable
          </Badge>
        </div>
      ) : (
        /* Primary Metrics Cluster: 6 Balanced Instrument Cells */
        <div className="p-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-stretch">
            {/* 1. Primary Temperature & Condition */}
            <div className="p-3.5 rounded-xl bg-salvus-surface-elevated/50 border border-salvus-border flex flex-col justify-between min-h-[92px]">
              <div className="flex items-center justify-between text-salvus-text-muted text-xs">
                <span>Temperature</span>
                <WeatherIcon
                  condition={current.condition}
                  weatherCode={current.weather_code}
                  isDay={current.is_day}
                  size={16}
                />
              </div>
              <div className="mt-1">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-medium text-salvus-text-primary font-mono tabular-nums leading-none">
                    {Math.round(current.temperature)}°
                  </span>
                  {current.feels_like !== undefined && (
                    <span className="text-xs text-salvus-text-muted font-mono tabular-nums">
                      feels {Math.round(current.feels_like)}°
                    </span>
                  )}
                </div>
                <span className="text-xs text-salvus-text-secondary block truncate mt-1">
                  {current.condition}
                </span>
              </div>
            </div>

            {/* 2. Precipitation / Rain */}
            <div className="p-3.5 rounded-xl bg-salvus-surface-elevated/50 border border-salvus-border flex flex-col justify-between min-h-[92px]">
              <div className="flex items-center justify-between text-salvus-text-muted text-xs">
                <span>Precipitation</span>
                <Droplets size={16} strokeWidth={1.5} className="text-salvus-text-muted" />
              </div>
              <div className="mt-1">
                <span className="text-xl font-medium text-salvus-text-primary font-mono tabular-nums block leading-none">
                  {current.precipitation_probability > 0
                    ? `${current.precipitation_probability}%`
                    : current.precipitation > 0
                      ? `${current.precipitation} mm`
                      : '0%'}
                </span>
                <span className="text-xs text-salvus-text-muted block truncate mt-1">
                  {current.precipitation > 0 ? `${current.precipitation} mm/h` : 'No active rain'}
                </span>
              </div>
            </div>

            {/* 3. Wind */}
            <div className="p-3.5 rounded-xl bg-salvus-surface-elevated/50 border border-salvus-border flex flex-col justify-between min-h-[92px]">
              <div className="flex items-center justify-between text-salvus-text-muted text-xs">
                <span>Wind speed</span>
                <Wind size={16} strokeWidth={1.5} className="text-salvus-text-muted" />
              </div>
              <div className="mt-1">
                <span className="text-xl font-medium text-salvus-text-primary font-mono tabular-nums block leading-none">
                  {Math.round(current.wind_speed)}{' '}
                  <span className="text-xs font-normal text-salvus-text-muted">km/h</span>
                </span>
                <span className="text-xs text-salvus-text-muted block truncate mt-1">
                  {current.wind_gusts > current.wind_speed
                    ? `Gusts ${Math.round(current.wind_gusts)} km/h`
                    : 'Steady breeze'}
                </span>
              </div>
            </div>

            {/* 4. Storm Risk */}
            <div className="p-3.5 rounded-xl bg-salvus-surface-elevated/50 border border-salvus-border flex flex-col justify-between min-h-[92px]">
              <div className="flex items-center justify-between text-salvus-text-muted text-xs">
                <span>Storm risk</span>
                <Zap size={16} strokeWidth={1.5} className="text-salvus-text-muted" />
              </div>
              <div className="mt-1">
                <span
                  className={`text-sm font-medium block truncate leading-none ${
                    current.thunderstorm_risk === 'ACTIVE' ||
                    current.thunderstorm_risk === 'OBSERVED'
                      ? 'text-rose-400'
                      : current.thunderstorm_risk === 'LIKELY'
                        ? 'text-amber-400'
                        : 'text-salvus-text-primary'
                  }`}
                >
                  {current.thunderstorm_risk || (current.weather_code >= 95 ? 'Active' : 'None')}
                </span>
                <span className="text-xs text-salvus-text-muted block truncate mt-1 font-mono">
                  {current.is_thunderstorm_derived ? 'CAPE derived' : 'Radar verified'}
                </span>
              </div>
            </div>

            {/* 5. Active Advisories */}
            <div className="p-3.5 rounded-xl bg-salvus-surface-elevated/50 border border-salvus-border flex flex-col justify-between min-h-[92px]">
              <div className="flex items-center justify-between text-salvus-text-muted text-xs">
                <span>Advisories</span>
                <Shield size={16} strokeWidth={1.5} className="text-salvus-text-muted" />
              </div>
              <div className="mt-1">
                <span
                  className={`text-xl font-medium font-mono tabular-nums block leading-none ${
                    activeWarningsCount > 0 ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  {activeWarningsCount}
                </span>
                <span className="text-xs text-salvus-text-muted block truncate mt-1">
                  {activeWarningsCount > 0 ? 'Active in sector' : 'Normal conditions'}
                </span>
              </div>
            </div>

            {/* 6. Telemetry Timestamp */}
            <div className="p-3.5 rounded-xl bg-salvus-surface-elevated/50 border border-salvus-border flex flex-col justify-between min-h-[92px]">
              <div className="flex items-center justify-between text-salvus-text-muted text-xs">
                <span>Updated</span>
                <Clock size={16} strokeWidth={1.5} className="text-salvus-text-muted" />
              </div>
              <div className="mt-1">
                <span className="text-xs font-medium text-salvus-text-primary font-mono tabular-nums block leading-none truncate">
                  {observedAt ? formatRelativeFreshness(observedAt) : 'Just now'}
                </span>
                <span className="text-xs text-salvus-text-muted block truncate mt-1 font-mono">
                  {status === 'AVAILABLE' ? 'Verified feed' : status.toLowerCase()}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export default LocalConditionsBar
