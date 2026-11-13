import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  RefreshCw,
  Activity,
  Radio,
  MapPin,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  X,
  AlertOctagon,
  Check,
  Loader2,
} from 'lucide-react'
import { useLocation } from '../hooks/useLocation'
import { useAlerts } from '../hooks/useAlerts'
import { formatRelativeFreshness } from '../services/locationIntelligenceService'
import { LANDMARKS } from '../lib/location'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { StatusIndicator } from '../components/ui/StatusIndicator'
import { LocalConditionsBar } from '../components/citizen/LocalConditionsBar'
import { ShortTermForecast } from '../components/citizen/ShortTermForecast'
import { LocalStatusBanner } from '../components/citizen/LocalStatusBanner'
import { AlertInteractionStatus, formatAlertDistance } from '../lib/alertNormalization'

/**
 * CitizenAlerts Component
 *
 * Civil defense and meteorological awareness center for citizens.
 * Delivers verified multi-source hazard warnings, environmental telemetry,
 * and emergency guidance with instrument clarity and quiet chrome.
 */
export const CitizenAlerts = () => {
  const navigate = useNavigate()
  const { location, isAcquiring, requestLocation, selectLandmark } = useLocation()

  // Centralized Single Source of Truth
  const {
    alerts,
    badgeCount,
    criticalCount,
    warningCount,
    watchCount,
    status,
    fetchError,
    lastFetchedAt,
    sourcesHealth,
    weatherData,
    isWeatherLoading,
    areaSafety,
    isDemoMode,
    setIsDemoMode,
    setIsRegionalMode,
    refreshAlerts,
    markAsRead,
    markAllAsRead,
    userInteractions,
  } = useAlerts()

  // Filter & modal state
  const [selectedFilter, setSelectedFilter] = useState('all')
  const [activeAlertDetail, setActiveAlertDetail] = useState(null)
  const [, setFreshnessTick] = useState(0)

  const alertModalRef = useRef(null)

  // Auto-updating relative timestamp tick (every 30 seconds)
  useEffect(() => {
    const timer = setInterval(() => {
      setFreshnessTick((t) => t + 1)
    }, 30000)
    return () => clearInterval(timer)
  }, [])

  // Escape key + body scroll lock for alert detail modal
  useEffect(() => {
    if (!activeAlertDetail) return
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (alertModalRef.current) alertModalRef.current.focus()

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setActiveAlertDetail(null)
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = originalOverflow
    }
  }, [activeAlertDetail])

  const hasCoordinates =
    typeof location?.latitude === 'number' && typeof location?.longitude === 'number'

  const handleOpenAlertDetail = (alertItem) => {
    const matched = alerts.find((a) => a.id === alertItem.id) || alertItem
    setActiveAlertDetail(matched)
    if (matched?.id) {
      markAsRead(matched.id)
    }
  }

  const CANONICAL_SOURCES = [
    { id: 'sachet_ndma', name: 'SACHET', defaultStatus: 'LIVE', isLive: true },
    {
      id: 'imd_india',
      name: 'IMD Direct',
      defaultStatus: 'VIA SACHET',
      isLive: false,
    },
    { id: 'osdma_satark', name: 'OSDMA', defaultStatus: 'CONFIG REQUIRED', isLive: false },
    { id: 'odisha_flood', name: 'WRD', defaultStatus: 'CONFIG REQUIRED', isLive: false },
    { id: 'gdacs', name: 'GDACS', defaultStatus: 'LIVE', isLive: true },
    { id: 'usgs_earthquake', name: 'USGS', defaultStatus: 'LIVE', isLive: true },
    { id: 'open_meteo', name: 'Open-Meteo', defaultStatus: 'LIVE', isLive: true },
  ]

  const getSourceHealthDisplay = (src) => {
    const match = (sourcesHealth || []).find(
      (s) =>
        s.source_id === src.id ||
        s.sourceId === src.id ||
        s.display_name === src.name ||
        s.displayName === src.name ||
        (s.source_name && s.source_name.toLowerCase().includes(src.name.toLowerCase()))
    )
    if (match) {
      const isLive =
        match.is_live ??
        match.isLive ??
        (match.status === 'AVAILABLE' && (match.status_label === 'LIVE' || !match.status_label))
      const label =
        match.status_label ||
        match.statusLabel ||
        (isLive ? 'LIVE' : match.status === 'UNAVAILABLE' ? src.defaultStatus : match.status)
      return {
        name: match.display_name || match.displayName || src.name,
        label,
        isLive: Boolean(isLive),
      }
    }
    return { name: src.name, label: src.defaultStatus, isLive: src.isLive }
  }

  const degradedSources = sourcesHealth.filter(
    (s) =>
      s.status === 'DEGRADED' ||
      s.status === 'UNAVAILABLE' ||
      s.status === 'ERROR' ||
      s.status === 'FAILED'
  )
  const hasDegradedSources = degradedSources.length > 0
  const isPartialCoverage = hasDegradedSources || status === 'PARTIAL'

  // Filter alerts by severity tab
  const filteredAlerts = alerts.filter((a) => {
    if (selectedFilter === 'all') return true
    if (selectedFilter === 'critical') return a.severity === 'CRITICAL'
    if (selectedFilter === 'warning') return a.severity === 'WARNING'
    if (selectedFilter === 'watch') {
      return ['WATCH', 'ADVISORY', 'INFO'].includes(a.severity)
    }
    return true
  })

  const filters = [
    { id: 'all', label: 'All events', count: alerts.length },
    { id: 'critical', label: 'Critical', count: criticalCount },
    { id: 'warning', label: 'Warnings', count: warningCount },
    { id: 'watch', label: 'Watches', count: watchCount },
  ]

  const getCardVariant = (severity) => {
    switch (severity) {
      case 'CRITICAL':
        return 'critical'
      case 'WARNING':
        return 'warning'
      case 'WATCH':
      case 'ADVISORY':
      case 'INFO':
        return 'info'
      default:
        return 'default'
    }
  }

  const getBadgeVariant = (severity) => {
    switch (severity) {
      case 'CRITICAL':
        return 'critical'
      case 'WARNING':
        return 'warning'
      case 'WATCH':
      case 'ADVISORY':
      case 'INFO':
        return 'info'
      default:
        return 'neutral'
    }
  }

  const isLocationOff =
    !hasCoordinates &&
    (location.source === 'UNKNOWN' ||
      location.status === 'DENIED' ||
      location.permission === 'DENIED' ||
      location.status === 'IDLE')

  const isLoading = status === 'LOADING'

  return (
    <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-8 lg:px-12 py-6 sm:py-8">
      {/* Page Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap text-xs text-salvus-text-secondary">
            <span className="font-medium text-salvus-text-muted">Civil defense telemetry</span>
            {criticalCount > 0 && (
              <>
                <span className="h-1 w-1 rounded-full bg-salvus-border-strong" />
                <span className="font-semibold text-salvus-critical font-mono tabular-nums">
                  {criticalCount} critical active
                </span>
              </>
            )}
            {badgeCount > 0 && (
              <>
                <span className="h-1 w-1 rounded-full bg-salvus-border-strong" />
                <span className="font-medium text-salvus-info font-mono tabular-nums">
                  {badgeCount} unread
                </span>
              </>
            )}
          </div>

          <h1 className="text-2xl sm:text-3xl font-semibold text-salvus-text-primary tracking-tight">
            Local Conditions & Advisories
          </h1>
        </div>

        {/* Action Controls: Refresh, Simulation Toggle & Feed Status */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => refreshAlerts(true)}
            disabled={isLoading}
            className="h-9 px-3.5 rounded-lg bg-salvus-surface border border-salvus-border hover:border-salvus-border-strong text-salvus-text-secondary hover:text-salvus-text-primary text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh weather and hazard telemetry"
            aria-label="Refresh telemetry feeds"
          >
            <RefreshCw
              size={14}
              strokeWidth={1.5}
              className={
                isLoading ? 'animate-spin text-salvus-text-secondary' : 'text-salvus-text-muted'
              }
            />
            <span>{isLoading ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDemoMode((prev) => !prev)}
            className={`h-9 px-3.5 rounded-lg border text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
              isDemoMode
                ? 'bg-salvus-surface-elevated border-amber-500/50 text-amber-400'
                : 'bg-salvus-surface border-salvus-border text-salvus-text-secondary hover:text-salvus-text-primary'
            }`}
            title="Toggle simulated drills and testing alerts"
          >
            <Activity
              size={14}
              strokeWidth={1.5}
              className={isDemoMode ? 'text-amber-400' : 'text-salvus-text-muted'}
            />
            <span>{isDemoMode ? 'Simulation mode' : 'Live telemetry'}</span>
          </button>

          <StatusIndicator
            status={
              fetchError || status === 'UNAVAILABLE'
                ? 'critical'
                : status === 'PARTIAL'
                  ? 'warning'
                  : 'safe'
            }
            label={
              fetchError || status === 'UNAVAILABLE'
                ? 'Feeds offline'
                : lastFetchedAt
                  ? `Checked ${formatRelativeFreshness(lastFetchedAt)}`
                  : 'Feeds active'
            }
            showDot={true}
          />
        </div>
      </header>

      {/* Layer 1: Persistent Local Conditions Bar */}
      <LocalConditionsBar
        weather={weatherData}
        location={location}
        isLoading={isWeatherLoading}
        isLocationOff={isLocationOff}
        activeWarningsCount={warningCount + criticalCount}
        onRequestLocation={() => requestLocation({ timeout: 8000 })}
        onSelectLandmark={(landmarkName) => {
          selectLandmark(landmarkName)
          setIsRegionalMode(false)
        }}
        landmarks={LANDMARKS}
        isAcquiring={isAcquiring}
      />

      {/* Layer 2: Grounded Local Status Verdict */}
      <LocalStatusBanner
        hazards={alerts}
        areaSafety={areaSafety}
        weather={weatherData}
        isLocationOff={isLocationOff}
        onOpenAlertDetail={handleOpenAlertDetail}
      />

      {/* Layer 3: Near-Term Environmental Forecast */}
      {weatherData && (weatherData.hourly?.length > 0 || isWeatherLoading) && (
        <ShortTermForecast
          hourly={weatherData.hourly || []}
          current={weatherData.current}
          observedAt={weatherData.observedAt}
          status={weatherData.status}
          isLoading={isWeatherLoading}
        />
      )}

      {/* Operational Feed Health Matrix */}
      <section
        aria-label="Provider health telemetry"
        className="mb-6 p-4 rounded-2xl bg-salvus-surface border border-salvus-border"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 pb-2.5 border-b border-salvus-border">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-salvus-text-primary">Feed health</span>
            <span className="text-xs text-salvus-text-muted">· Verified emergency sources</span>
          </div>
          <span className="text-xs text-salvus-text-muted font-mono">Direct telemetry status</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {CANONICAL_SOURCES.map((src) => {
            const h = getSourceHealthDisplay(src)
            return (
              <div
                key={src.id}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-salvus-surface-elevated border border-salvus-border text-xs"
                title={`${h.name}: ${h.label}`}
              >
                <span className="font-medium text-salvus-text-primary">{h.name}</span>
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    h.isLive ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span className="text-xs font-mono text-salvus-text-muted">{h.label}</span>
              </div>
            )
          })}
        </div>
      </section>

      {/* Local Hazards & Actionable Alerts Feed */}
      <section aria-label="Actionable local hazards and emergency alerts">
        <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-semibold text-salvus-text-primary">
                Local hazards and advisories
              </h2>
              <span className="text-xs font-mono tabular-nums px-2 py-0.5 rounded-md bg-salvus-surface-elevated border border-salvus-border text-salvus-text-secondary">
                {alerts.length} active
              </span>
            </div>

            {badgeCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="text-xs text-salvus-text-muted hover:text-salvus-text-primary font-medium hover:underline cursor-pointer transition-colors"
                title="Mark all active alerts as read"
              >
                Mark all read
              </button>
            )}
          </div>

          {/* Severity Filter Tabs */}
          <nav
            aria-label="Alert severity filters"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar"
          >
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFilter(f.id)}
                aria-pressed={selectedFilter === f.id}
                className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer flex items-center gap-2 ${
                  selectedFilter === f.id
                    ? 'bg-salvus-surface-elevated text-salvus-text-primary border border-salvus-border-strong'
                    : 'bg-salvus-surface border border-salvus-border text-salvus-text-secondary hover:text-salvus-text-primary'
                }`}
              >
                <span>{f.label}</span>
                <span className="text-xs font-mono tabular-nums text-salvus-text-muted">
                  {f.count}
                </span>
              </button>
            ))}
          </nav>
        </div>

        {/* Alert Cards Feed */}
        <main className="space-y-3.5" aria-live="polite">
          {isLoading && alerts.length === 0 ? (
            <Card
              padding="lg"
              className="text-center py-16 flex flex-col items-center justify-center"
            >
              <div className="flex items-center gap-2 mb-2">
                <Loader2
                  size={18}
                  strokeWidth={1.5}
                  className="animate-spin text-salvus-text-muted"
                />
                <h3 className="text-sm font-semibold text-salvus-text-primary">
                  Scanning verified hazard networks…
                </h3>
              </div>
              <p className="text-xs text-salvus-text-muted max-w-sm">
                Querying Open-Meteo Weather, IMD Warnings, OSDMA SATARK, Odisha Flood, USGS Seismic,
                GDACS, and SACHET NDMA feeds.
              </p>
            </Card>
          ) : (fetchError || status === 'UNAVAILABLE') && alerts.length === 0 ? (
            <Card
              padding="lg"
              className="text-center py-14 flex flex-col items-center justify-center"
            >
              <div className="p-3 rounded-xl bg-salvus-surface-elevated border border-salvus-border mb-3">
                <Radio size={24} strokeWidth={1.5} className="text-salvus-text-muted" />
              </div>
              <h3 className="text-base font-semibold text-salvus-text-primary">
                Disaster feeds temporarily unavailable
              </h3>
              <p className="text-xs sm:text-sm text-salvus-text-secondary mt-1 max-w-md leading-relaxed">
                Unable to establish connection to emergency dispatch networks. No unverified hazards
                are shown.
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => refreshAlerts(true)}
                className="mt-4"
              >
                Retry connection
              </Button>
            </Card>
          ) : filteredAlerts.length === 0 ? (
            /* Calm or Partial Empty State */
            <Card
              padding="lg"
              className="text-center py-12 sm:py-14 flex flex-col items-center justify-center"
            >
              <div className="p-3 rounded-xl bg-salvus-surface-elevated border border-salvus-border mb-3">
                {isPartialCoverage ? (
                  <AlertTriangle size={24} strokeWidth={1.5} className="text-amber-400" />
                ) : (
                  <ShieldCheck size={24} strokeWidth={1.5} className="text-emerald-400" />
                )}
              </div>
              <h3 className="text-base sm:text-lg font-semibold text-salvus-text-primary">
                {isPartialCoverage ? 'Partial warning coverage' : 'No active local warnings'}
              </h3>
              <p className="text-xs sm:text-sm text-salvus-text-secondary mt-1.5 max-w-md leading-relaxed">
                {isPartialCoverage
                  ? 'Some emergency telemetry feeds are unreachable. No active hazard advisories detected on reachable networks in your district.'
                  : 'All reachable civil defense, seismic, flood, and meteorological feeds report calm conditions in your district.'}
              </p>

              <div className="mt-5 pt-4 border-t border-salvus-border w-full max-w-lg">
                <div className="text-xs text-salvus-text-muted font-medium mb-3 text-center">
                  Provider health telemetry
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                  {CANONICAL_SOURCES.map((src) => {
                    const h = getSourceHealthDisplay(src)
                    return (
                      <div
                        key={src.id}
                        className="flex items-center justify-between px-3 py-2 rounded-lg bg-salvus-surface-elevated border border-salvus-border text-xs"
                      >
                        <span className="font-medium text-salvus-text-primary">{h.name}</span>
                        <span className="flex items-center gap-1.5 font-mono text-xs">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              h.isLive ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          <span className="text-salvus-text-muted">{h.label}</span>
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {!isDemoMode && (
                <button
                  type="button"
                  onClick={() => setIsDemoMode(true)}
                  className="mt-4 text-xs text-salvus-text-muted hover:text-salvus-text-primary font-medium hover:underline cursor-pointer"
                >
                  Preview disaster scenarios in simulation mode
                </button>
              )}
            </Card>
          ) : (
            /* Actionable Alert Cards */
            filteredAlerts.map((alert) => {
              const isUnseen =
                !userInteractions[alert.id] ||
                userInteractions[alert.id]?.status === AlertInteractionStatus.UNSEEN

              const classification =
                alert.alert_classification ||
                alert.alertClassification ||
                (alert.is_derived
                  ? 'SALVUS DERIVED'
                  : alert.source_type === 'WEATHER_SERVICE' ||
                      alert.sourceType === 'WEATHER_SERVICE'
                    ? 'FORECAST'
                    : 'OFFICIAL WARNING')

              const isOfficial = classification === 'OFFICIAL WARNING'
              const isForecast = classification === 'FORECAST'
              const isDerived = classification === 'SALVUS DERIVED'

              const relevance = alert.relevanceLevel || alert.relevance_level || 'LOCAL'
              const isLocal =
                relevance === 'IMMEDIATE' ||
                relevance === 'LOCAL' ||
                relevance === 'CRITICAL' ||
                relevance === 'HIGH' ||
                alert.isWithinAffectedArea
              const isRegional =
                relevance === 'REGIONAL' || relevance === 'MODERATE' || relevance === 'LOW'

              const hasPointDistance =
                typeof alert.distanceKm === 'number' && alert.distanceKm !== null
              const distanceDisplay = hasPointDistance
                ? alert.distanceFormatted || formatAlertDistance(alert.distanceKm)
                : alert.distanceFormatted ||
                  (isRegional ? 'Regional warning' : 'Applicable to your district')

              const affectedAreaText = alert.affectedArea || alert.affected_area || null

              return (
                <article key={alert.id}>
                  <Card
                    variant={getCardVariant(alert.severity)}
                    padding="md"
                    onClick={() => handleOpenAlertDetail(alert)}
                    className="cursor-pointer transition-colors hover:border-salvus-border-strong focus-within:ring-1 focus-within:ring-salvus-border-strong relative"
                  >
                    {/* Header: Severity, Classification, Relevance Scope, Unread Badge, Distance & Time */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 mb-2.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant={getBadgeVariant(alert.severity)} dot={true}>
                          {alert.severity}
                        </Badge>

                        {isOfficial && <Badge variant="critical">Official warning</Badge>}
                        {isForecast && <Badge variant="info">Forecast</Badge>}
                        {isDerived && <Badge variant="neutral">Derived analysis</Badge>}

                        {isLocal ? (
                          <Badge variant="safe">Local</Badge>
                        ) : isRegional ? (
                          <Badge variant="neutral">Regional</Badge>
                        ) : null}

                        {isUnseen && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded font-mono font-medium bg-salvus-critical/15 text-salvus-critical border border-salvus-critical/30">
                            New
                          </span>
                        )}

                        {alert.sources_matched?.length > 1 && (
                          <span className="text-xs font-mono text-salvus-text-muted">
                            · {alert.sources_matched.length} feeds verified
                          </span>
                        )}

                        <span className="text-xs font-mono text-salvus-text-muted tabular-nums">
                          · {alert.observedTime}
                        </span>
                      </div>

                      {/* Distance / Scope Label */}
                      <div className="flex items-center gap-1.5 text-xs text-salvus-text-muted shrink-0">
                        <MapPin size={13} strokeWidth={1.5} className="text-salvus-text-muted" />
                        <span className="font-medium text-salvus-text-secondary font-mono tabular-nums">
                          {distanceDisplay}
                        </span>
                      </div>
                    </div>

                    {/* What Happened (Title) */}
                    <h3 className="text-base font-semibold text-salvus-text-primary tracking-tight">
                      {alert.title}
                    </h3>

                    {/* Area Warning Scope */}
                    {affectedAreaText && (
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-salvus-text-secondary">
                        <span className="text-salvus-text-muted">Applicable to:</span>
                        <span className="font-medium text-salvus-text-primary">
                          {affectedAreaText}
                        </span>
                      </div>
                    )}

                    {/* Why It Matters */}
                    <p className="text-xs sm:text-sm text-salvus-text-secondary mt-1.5 leading-relaxed">
                      {alert.whyItMatters}
                    </p>

                    {/* What to do & What to avoid */}
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="bg-salvus-surface-elevated/60 border border-salvus-border rounded-lg p-3">
                        <span className="text-xs font-medium text-emerald-400 block mb-1">
                          What to do
                        </span>
                        <p className="text-xs text-salvus-text-primary leading-relaxed font-medium">
                          {alert.what_to_do || alert.recommendedAction}
                        </p>
                      </div>
                      {alert.what_to_avoid && (
                        <div className="bg-salvus-surface-elevated/60 border border-salvus-border rounded-lg p-3">
                          <span className="text-xs font-medium text-rose-400 block mb-1">
                            What to avoid
                          </span>
                          <p className="text-xs text-salvus-text-primary leading-relaxed font-medium">
                            {alert.what_to_avoid}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Secondary Meta: Source, Timestamps & View Details */}
                    <div className="mt-3.5 pt-2.5 border-t border-salvus-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-salvus-text-muted">
                      <div className="flex items-center gap-2 flex-wrap font-mono">
                        <span>
                          Source:{' '}
                          <strong className="font-medium text-salvus-text-secondary">
                            {alert.source}
                          </strong>
                        </span>
                        {alert.expiresAt && (
                          <span className="text-salvus-text-muted">
                            · Expires {formatRelativeFreshness(alert.expiresAt)}
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-medium text-salvus-text-primary flex items-center gap-1 shrink-0">
                        <span>View details</span>
                        <ArrowRight size={13} strokeWidth={1.5} />
                      </span>
                    </div>
                  </Card>
                </article>
              )
            })
          )}
        </main>
      </section>

      {/* Verified Monitoring Networks Footer */}
      <footer
        aria-label="Disaster intelligence telemetry sources"
        className="mt-10 pt-6 border-t border-salvus-border"
      >
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <span className="text-xs font-medium text-salvus-text-muted">
            Verified monitoring networks
          </span>
          <span className="text-xs text-salvus-text-muted font-mono">
            Continuous multi-source validation
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          {CANONICAL_SOURCES.map((src) => {
            const h = getSourceHealthDisplay(src)
            return (
              <div
                key={src.id}
                className="p-3 rounded-lg bg-salvus-surface border border-salvus-border flex items-center justify-between"
              >
                <div>
                  <span className="font-medium text-salvus-text-primary block">{h.name}</span>
                  <span className="text-xs font-mono text-salvus-text-muted">{h.label}</span>
                </div>
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    h.isLive ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                  title={h.label}
                />
              </div>
            )
          })}
        </div>
      </footer>

      {/* Alert Detail Dialog */}
      {activeAlertDetail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="alert-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setActiveAlertDetail(null)
            }
          }}
        >
          <div
            ref={alertModalRef}
            tabIndex={-1}
            className="bg-salvus-surface border border-salvus-border rounded-2xl max-w-xl w-full p-6 sm:p-7 shadow-xl relative text-salvus-text-primary max-h-[88vh] overflow-y-auto outline-none"
          >
            {/* Header: Severity & Close */}
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-salvus-border">
              <div className="flex items-center gap-2">
                <Badge variant={getBadgeVariant(activeAlertDetail.severity)} dot={true}>
                  {activeAlertDetail.severity}
                </Badge>
                <span className="text-xs text-salvus-text-muted font-mono">
                  {activeAlertDetail.distance}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveAlertDetail(null)}
                aria-label="Close advisory details"
                className="text-salvus-text-muted hover:text-salvus-text-primary p-1 cursor-pointer"
              >
                <X size={18} strokeWidth={1.5} />
              </button>
            </div>

            {/* What Happened */}
            <div>
              <span className="text-xs font-medium text-salvus-text-muted block">
                What happened
              </span>
              <h2
                id="alert-modal-title"
                className="text-lg font-semibold text-salvus-text-primary tracking-tight mt-0.5"
              >
                {activeAlertDetail.title}
              </h2>
              <p className="text-xs sm:text-sm text-salvus-text-secondary mt-1.5 leading-relaxed">
                {activeAlertDetail.summary}
              </p>
            </div>

            {/* Why It Matters */}
            <div className="mt-4 bg-salvus-surface-elevated border border-salvus-border rounded-xl p-3.5">
              <span className="text-xs font-medium text-salvus-text-primary block mb-1">
                Why it matters
              </span>
              <p className="text-xs sm:text-sm text-salvus-text-secondary leading-relaxed">
                {activeAlertDetail.whyItMatters}
              </p>
              <div className="mt-2.5 pt-2 border-t border-salvus-border grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-salvus-text-muted font-mono">
                <div>
                  <span>Issued: </span>
                  <span className="text-salvus-text-secondary">
                    {activeAlertDetail.observedTime || 'Recent'}
                  </span>
                </div>
                <div>
                  <span>Valid until: </span>
                  <span className="text-salvus-text-secondary">
                    {activeAlertDetail.expires_at ||
                      activeAlertDetail.valid_to ||
                      'Active monitoring'}
                  </span>
                </div>
                {activeAlertDetail.affectedArea && (
                  <div className="sm:col-span-2">
                    <span>Affected sector: </span>
                    <span className="text-salvus-text-secondary">
                      {activeAlertDetail.affectedArea}
                    </span>
                    {activeAlertDetail.radiusKm && (
                      <span> · {activeAlertDetail.radiusKm} km radius</span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* What To Do & What To Avoid */}
            <div className="mt-4 space-y-3">
              <div>
                <span className="text-xs font-medium text-salvus-text-primary block mb-2">
                  What to do
                </span>
                <div className="space-y-2">
                  {(activeAlertDetail.actions?.length > 0
                    ? activeAlertDetail.actions
                    : [activeAlertDetail.what_to_do || activeAlertDetail.recommendedAction]
                  ).map((act, idx) => (
                    <div
                      key={idx}
                      className="bg-salvus-surface-elevated border border-salvus-border rounded-lg p-3 flex items-start gap-2.5 text-xs text-salvus-text-primary"
                    >
                      <Check
                        size={14}
                        strokeWidth={1.5}
                        className="text-emerald-400 shrink-0 mt-0.5"
                      />
                      <span className="leading-relaxed font-medium">{act}</span>
                    </div>
                  ))}
                </div>
              </div>

              {activeAlertDetail.what_to_avoid && (
                <div>
                  <span className="text-xs font-medium text-salvus-text-primary block mb-2">
                    What to avoid
                  </span>
                  <div className="bg-salvus-surface-elevated border border-salvus-border rounded-lg p-3 text-xs text-rose-300 leading-relaxed flex items-start gap-2">
                    <AlertOctagon
                      size={14}
                      strokeWidth={1.5}
                      className="text-rose-400 shrink-0 mt-0.5"
                    />
                    <span>{activeAlertDetail.what_to_avoid}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Multi-Source Evidence Consensus */}
            {activeAlertDetail.sources_matched?.length > 1 && (
              <div className="mt-4 p-3 bg-salvus-surface-elevated border border-salvus-border rounded-xl">
                <span className="text-xs font-medium text-salvus-text-secondary block mb-1.5">
                  Consensus ({activeAlertDetail.sources_matched.length} contributing feeds)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeAlertDetail.sources_matched.map((src, idx) => (
                    <span
                      key={idx}
                      className="text-xs font-mono px-2 py-0.5 rounded bg-salvus-surface border border-salvus-border text-salvus-text-secondary"
                    >
                      {src}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Nearest Safe Refuge */}
            {activeAlertDetail.nearestShelter && (
              <div className="mt-4 p-3.5 bg-salvus-surface-elevated border border-salvus-border rounded-xl flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs text-salvus-text-muted block font-medium">
                    Recommended refuge
                  </span>
                  <strong className="text-xs sm:text-sm text-salvus-text-primary">
                    {activeAlertDetail.nearestShelter.name}
                  </strong>
                  <span className="text-xs text-emerald-400 block mt-0.5 font-mono">
                    {activeAlertDetail.nearestShelter.distance_km
                      ? `${activeAlertDetail.nearestShelter.distance_km.toFixed(1)} km away`
                      : 'Nearby sector'}{' '}
                    · {activeAlertDetail.nearestShelter.available_beds} beds available
                  </span>
                </div>
                <Button
                  variant="safe"
                  size="sm"
                  onClick={() => {
                    setActiveAlertDetail(null)
                    navigate(
                      `/citizen/map?shelterId=${activeAlertDetail.nearestShelter.id}&action=route`
                    )
                  }}
                  className="shrink-0"
                >
                  View route
                </Button>
              </div>
            )}

            {/* Source Provenance & Link */}
            <div className="mt-5 pt-3 border-t border-salvus-border space-y-2 text-xs text-salvus-text-muted font-mono">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span>
                  Source:{' '}
                  <strong className="text-salvus-text-secondary font-medium">
                    {activeAlertDetail.source}
                  </strong>
                </span>
                <span>
                  Provenance:{' '}
                  <strong className="text-salvus-text-secondary font-medium">
                    {activeAlertDetail.provenance}
                  </strong>
                </span>
              </div>
              {activeAlertDetail.sourceUrl && (
                <div>
                  <a
                    href={activeAlertDetail.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-salvus-text-primary hover:underline inline-flex items-center gap-1.5"
                  >
                    <span>View official source dispatch</span>
                    <ExternalLink size={12} strokeWidth={1.5} />
                  </a>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="mt-6 pt-3 border-t border-salvus-border flex justify-end">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setActiveAlertDetail(null)}
                className="w-full sm:w-auto"
              >
                Close advisory
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default CitizenAlerts
