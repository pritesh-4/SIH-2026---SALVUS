import { ShieldCheck, AlertTriangle, AlertCircle, Zap, CloudRain } from 'lucide-react'
import { Badge } from '../ui/Badge'

/**
 * LocalStatusBanner Component
 *
 * Grounded situational verdict answering:
 * 1. Is there an active threat in this sector?
 * 2. What specific precautions are recommended?
 *
 * Built with quiet neutral surfaces, semantic clarity, and restrained hierarchy.
 */
export const LocalStatusBanner = ({
  hazards = [],
  areaSafety = null,
  weather = null,
  isLocationOff = false,
  onOpenAlertDetail,
}) => {
  const current = weather?.current

  if (isLocationOff) {
    return null
  }

  // 1. Check for Active Hazards in user's area
  const criticalHazard = hazards.find(
    (h) => h.severity === 'CRITICAL' || h.relevance_level === 'CRITICAL'
  )
  const warningHazard = hazards.find(
    (h) => h.severity === 'WARNING' || h.relevance_level === 'HIGH'
  )
  const watchHazard = hazards.find(
    (h) => ['WATCH', 'ADVISORY'].includes(h.severity) || h.relevance_level === 'MODERATE'
  )

  // 2. Derive Weather Advisory signals if no critical disaster
  const isThunderstorm =
    (current?.condition || '').toLowerCase().includes('thunder') ||
    [95, 96, 99].includes(current?.weather_code)
  const isHeavyRain =
    (current?.condition || '').toLowerCase().includes('heavy rain') ||
    current?.weather_code === 65 ||
    (current?.precipitation || 0) >= 15.0
  const isLightRain =
    (current?.precipitation || 0) > 0.2 || (current?.precipitation_probability || 0) >= 50
  const isExtremeHeat = (current?.temperature || 0) >= 40.0
  const isHighWind = (current?.wind_gusts || 0) >= 50.0 || (current?.wind_speed || 0) >= 35.0

  let level = 'NORMAL'
  let title = 'Conditions look normal in your sector'
  let description =
    'No active disaster alerts or severe meteorological threats detected in your sector.'
  let recommendation =
    'Continue normal routines. Salvus monitors active emergency feeds continuously.'
  let targetHazard = null

  if (criticalHazard) {
    level = 'CRITICAL'
    title = criticalHazard.title || 'Immediate threat in your sector'
    description =
      criticalHazard.why_it_matters ||
      criticalHazard.description ||
      'Active high-severity hazard requiring immediate precautions.'
    recommendation =
      criticalHazard.recommended_action || 'Follow civil defense evacuation guidelines.'
    targetHazard = criticalHazard
  } else if (warningHazard) {
    level = 'WARNING'
    title = warningHazard.title || 'Hazard warning in your sector'
    description =
      warningHazard.why_it_matters ||
      warningHazard.description ||
      'Elevated hazard risk detected near your location.'
    recommendation =
      warningHazard.recommended_action || 'Exercise caution and avoid affected areas.'
    targetHazard = warningHazard
  } else if (watchHazard) {
    level = 'WATCH'
    title = watchHazard.title || 'Hazard watch active'
    description =
      watchHazard.why_it_matters ||
      watchHazard.description ||
      'Monitored conditions may escalate in your area.'
    recommendation =
      watchHazard.recommended_action || 'Stay alert to local weather and civil defense advisories.'
    targetHazard = watchHazard
  } else if (isThunderstorm) {
    level = 'WATCH'
    title = 'Thunderstorm activity developing'
    description = 'Atmospheric conditions indicate developing thunderstorm activity in your region.'
    recommendation =
      'Avoid exposed outdoor areas, tall trees, and metal structures if lightning increases.'
  } else if (isHeavyRain) {
    level = 'WARNING'
    title = 'Heavy rainfall advisory'
    description =
      'High precipitation rate active near your coordinates with localized waterlogging risk.'
    recommendation =
      'Avoid low-lying roads and underpasses. Drive with low beams and reduced speed.'
  } else if (isExtremeHeat) {
    level = 'ADVISORY'
    title = 'Elevated heat advisory'
    description = `High ambient temperature of ${Math.round(current.temperature)}°C recorded.`
    recommendation =
      'Stay well-hydrated, wear light clothing, and avoid prolonged direct sun exposure.'
  } else if (isHighWind) {
    level = 'ADVISORY'
    title = 'Brisk gusty winds advisory'
    description = `Wind gusts up to ${Math.round(current.wind_gusts || current.wind_speed)} km/h recorded.`
    recommendation = 'Secure loose outdoor items and beware of falling tree branches.'
  } else if (isLightRain) {
    level = 'ADVISORY'
    title = 'Light rain advisory'
    description = `${current.condition || 'Rain'} is currently affecting your sector.`
    recommendation = 'Carry rain protection. Roadways and footpaths may be slippery.'
  }

  // Visual styling maps: Quiet neutral card with refined semantic border and badge
  const configs = {
    CRITICAL: {
      badge: 'critical',
      badgeLabel: 'Critical threat',
      borderClass: 'border-l-4 border-l-salvus-critical',
      Icon: AlertCircle,
      iconColor: 'text-rose-400',
    },
    WARNING: {
      badge: 'warning',
      badgeLabel: 'Hazard warning',
      borderClass: 'border-l-4 border-l-salvus-warning',
      Icon: AlertTriangle,
      iconColor: 'text-amber-400',
    },
    WATCH: {
      badge: 'warning',
      badgeLabel: 'Weather watch',
      borderClass: 'border-l-4 border-l-amber-500/70',
      Icon: Zap,
      iconColor: 'text-amber-400',
    },
    ADVISORY: {
      badge: 'info',
      badgeLabel: 'Weather advisory',
      borderClass: 'border-l-4 border-l-salvus-info',
      Icon: CloudRain,
      iconColor: 'text-sky-400',
    },
    NORMAL: {
      badge: 'safe',
      badgeLabel: 'Normal conditions',
      borderClass: 'border-l-4 border-l-salvus-safe',
      Icon: ShieldCheck,
      iconColor: 'text-emerald-400',
    },
  }

  const currentConfig = configs[level] || configs.NORMAL
  const IconComponent = currentConfig.Icon

  return (
    <section
      aria-label="Current local status"
      className={`mb-6 p-5 rounded-2xl bg-salvus-surface border border-salvus-border ${currentConfig.borderClass}`}
    >
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="p-2 rounded-xl bg-salvus-surface-elevated border border-salvus-border/80 shrink-0 mt-0.5">
            <IconComponent
              size={20}
              strokeWidth={1.5}
              className={currentConfig.iconColor}
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <Badge variant={currentConfig.badge} dot={true}>
                {currentConfig.badgeLabel}
              </Badge>
              {areaSafety?.level === 'SAFE' && level === 'NORMAL' && (
                <span className="text-xs text-salvus-text-muted flex items-center gap-1">
                  <span>·</span>
                  <span>Area safety verified</span>
                </span>
              )}
            </div>

            <h2 className="text-base font-semibold text-salvus-text-primary">{title}</h2>

            <p className="text-xs sm:text-sm text-salvus-text-secondary mt-1 leading-relaxed max-w-2xl">
              {description}
            </p>

            {/* Actionable Guidance Box */}
            <div className="mt-3 p-3.5 rounded-xl bg-salvus-surface-elevated/70 border border-salvus-border/80 text-xs">
              <span className="text-xs font-medium text-salvus-text-muted block mb-1">
                Recommended action
              </span>
              <p className="text-xs text-salvus-text-primary leading-relaxed font-medium">
                {recommendation}
              </p>
            </div>
          </div>
        </div>

        {targetHazard && onOpenAlertDetail && (
          <div className="shrink-0 self-end md:self-center">
            <button
              type="button"
              onClick={() => onOpenAlertDetail(targetHazard)}
              className="h-9 px-4 rounded-lg bg-salvus-surface-elevated hover:bg-salvus-surface-hover border border-salvus-border text-xs font-medium text-salvus-text-primary transition-colors cursor-pointer"
            >
              View full advisory
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

export default LocalStatusBanner
