import { CloudLightning, Droplets, Zap, Info, Loader2 } from 'lucide-react'
import { deriveStormRiskAssessment } from '../../lib/weather'
import { Badge } from '../ui/Badge'
import { WeatherIcon } from '../ui/WeatherIcon'
import { formatRelativeFreshness } from '../../services/locationIntelligenceService'

/**
 * ShortTermForecast Component
 *
 * Near-term meteorological timeline displaying hourly condition forecasts.
 * Engineered for fast, calm reading: tabular figures, quiet cards, and no emoji decoration.
 */
export const ShortTermForecast = ({
  hourly = [],
  current = null,
  observedAt = null,
  isLoading = false,
  status = 'AVAILABLE',
}) => {
  if (isLoading && hourly.length === 0) {
    return (
      <section
        aria-label="Near-term environmental forecast"
        className="mb-6 rounded-2xl bg-salvus-surface border border-salvus-border p-5"
      >
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-salvus-text-secondary">
          <Loader2 size={16} strokeWidth={1.5} className="animate-spin text-salvus-text-muted" />
          <span>Reading hourly meteorological telemetry…</span>
        </div>
      </section>
    )
  }

  if (status === 'UNAVAILABLE' || (!hourly.length && !current)) {
    return null
  }

  const stormAssessment = deriveStormRiskAssessment(hourly, current)

  const rainHours = hourly.filter(
    (h) => h.precipitation_probability >= 50 || h.precipitation >= 1.0
  )
  const highWindHours = hourly.filter((h) => h.wind_speed >= 35)

  let insightText = 'Clear atmospheric conditions expected over the coming hours.'

  if (stormAssessment) {
    insightText = `Thunderstorm activity expected (${stormAssessment.expectedWindow}). Avoid exposed outdoor areas.`
  } else if (rainHours.length > 0) {
    insightText = `Rain likely around ${rainHours[0].time} (${rainHours[0].precipitation_probability}% probability). Carry rain protection.`
  } else if (highWindHours.length > 0) {
    insightText = `Brisk winds gusting around ${highWindHours[0].time}. Secure loose outdoor objects.`
  } else if (current?.summary) {
    insightText = current.summary
  }

  return (
    <section
      aria-label="Near-term environmental forecast"
      className="mb-6 rounded-2xl bg-salvus-surface border border-salvus-border p-5"
    >
      {/* 1. Storm Risk Assessment (If Active) */}
      {stormAssessment && (
        <div className="mb-4 rounded-xl border border-salvus-border bg-salvus-surface-elevated/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <CloudLightning
                size={18}
                strokeWidth={1.5}
                className="text-amber-400"
                aria-hidden="true"
              />
              <h3 className="text-xs font-semibold text-salvus-text-primary">
                Thunderstorm risk assessment
              </h3>
            </div>
            <Badge
              variant={stormAssessment.riskLevel === 'HIGH' ? 'critical' : 'warning'}
              size="sm"
              dot={true}
            >
              {stormAssessment.riskLevel === 'HIGH' ? 'High risk' : 'Elevated risk'} (
              {stormAssessment.maxProb}%)
            </Badge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs mb-3">
            <div className="bg-salvus-surface border border-salvus-border rounded-lg p-2.5">
              <span className="text-xs text-salvus-text-muted block mb-0.5">Expected window</span>
              <span className="font-mono text-salvus-text-primary tabular-nums font-medium">
                {stormAssessment.expectedWindow}
              </span>
            </div>

            <div className="bg-salvus-surface border border-salvus-border rounded-lg p-2.5">
              <span className="text-xs text-salvus-text-muted block mb-0.5">Precipitation</span>
              <span className="font-mono text-salvus-text-primary tabular-nums font-medium">
                {stormAssessment.maxPrecip > 0 ? `${stormAssessment.maxPrecip} mm` : 'Variable'}
              </span>
            </div>

            <div className="bg-salvus-surface border border-salvus-border rounded-lg p-2.5">
              <span className="text-xs text-salvus-text-muted block mb-0.5">Peak winds</span>
              <span className="font-mono text-salvus-text-primary tabular-nums font-medium">
                {Math.round(stormAssessment.maxWind)} km/h
              </span>
            </div>

            <div className="bg-salvus-surface border border-salvus-border rounded-lg p-2.5">
              <span className="text-xs text-salvus-text-muted block mb-0.5">Telemetry feed</span>
              <span className="font-mono text-salvus-text-primary block truncate font-medium">
                Open-Meteo
              </span>
            </div>
          </div>

          <div className="text-xs text-salvus-text-secondary leading-relaxed bg-salvus-surface border border-salvus-border rounded-lg p-3">
            <span className="font-medium text-salvus-text-primary">Guidance: </span>
            {stormAssessment.recommendedAction}
          </div>
        </div>
      )}

      {/* 2. Forecast Section Header */}
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium text-salvus-text-primary">Next few hours</span>
          <span className="h-1 w-1 rounded-full bg-salvus-border-strong" />
          <span className="text-salvus-text-muted">Short-term forecast</span>
        </div>
        <span className="text-xs text-salvus-text-muted font-mono hidden sm:inline tabular-nums">
          {observedAt ? formatRelativeFreshness(observedAt, 'Hourly feed') : 'Open-Meteo telemetry'}
        </span>
      </div>

      {/* 3. Hourly Timeline Cards */}
      <div className="flex items-stretch gap-2.5 sm:gap-3 overflow-x-auto pb-2 pt-1 no-scrollbar">
        {hourly.slice(0, 7).map((item, idx) => {
          const isStorm =
            (item.condition || '').toLowerCase().includes('thunder') ||
            [95, 96, 99].includes(item.weather_code)
          return (
            <div
              key={item.time_iso || idx}
              className="min-w-[104px] sm:min-w-[116px] p-3 rounded-xl bg-salvus-surface-elevated/50 border border-salvus-border flex flex-col items-center justify-between text-center"
            >
              <span className="text-xs font-mono text-salvus-text-muted tabular-nums">
                {item.time}
              </span>

              <div className="my-2 p-1.5 rounded-lg bg-salvus-surface border border-salvus-border/60">
                <WeatherIcon
                  condition={item.condition}
                  weatherCode={item.weather_code}
                  isDay={1}
                  size={18}
                />
              </div>

              <div className="w-full">
                <span className="text-sm font-medium font-mono text-salvus-text-primary tabular-nums block">
                  {Math.round(item.temperature)}°
                </span>
                <span
                  className="text-xs text-salvus-text-muted truncate block max-w-[92px] mx-auto mt-0.5"
                  title={item.condition}
                >
                  {item.condition}
                </span>

                {/* Rain/Storm probability tag */}
                <div className="mt-2 pt-2 border-t border-salvus-border flex items-center justify-center gap-1.5 text-xs text-salvus-text-muted font-mono tabular-nums">
                  {isStorm ? (
                    <Zap size={12} strokeWidth={1.5} className="text-amber-400 shrink-0" />
                  ) : (
                    <Droplets
                      size={12}
                      strokeWidth={1.5}
                      className="text-salvus-text-muted shrink-0"
                    />
                  )}
                  <span>{item.precipitation_probability}%</span>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* 4. Grounded Situational Insight */}
      {!stormAssessment && (
        <div className="mt-3 p-3 rounded-xl bg-salvus-surface-elevated/40 border border-salvus-border text-xs flex items-center gap-2.5 text-salvus-text-secondary">
          <Info size={15} strokeWidth={1.5} className="text-salvus-text-muted shrink-0" />
          <span className="leading-relaxed">{insightText}</span>
        </div>
      )}
    </section>
  )
}

export default ShortTermForecast
