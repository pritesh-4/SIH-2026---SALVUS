import { useEffect, useMemo, useState } from 'react'
import { AlertRow } from '../components/citizen/AlertRow'
import { LocationBar } from '../components/citizen/LocationBar'
import { WeatherCard } from '../components/citizen/WeatherCard'
import { PortalPage } from '../components/common/PortalPage'
import { SideMap } from '../components/common/SideMap'
import { Button, Card, ErrorState, LoadingState } from '../components/ui'
import { bySeverity } from '../features/citizen/alerts/groupByState'
import { useAlertsElsewhere } from '../features/citizen/alerts/useAlertsElsewhere'
import { useAlerts } from '../hooks/useAlerts'
import { useLocation } from '../hooks/useLocation'
import { useNow } from '../hooks/useNow'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { alertsForMap, areaFrame } from '../lib/areaMap'
import { formatRelativeFreshness } from '../lib/freshness'

const NONE = []
const DOWN = new Set(['FAILED', 'ERROR', 'DEGRADED', 'UNAVAILABLE'])

const Near = ({ alerts, status, interactions, onRead, onRetry }) => {
  if (status === 'IDLE' || status === 'LOADING') {
    return <LoadingState variant="skeleton" lines={4} label="Loading alerts" />
  }
  if (status === 'UNAVAILABLE' || status === 'ERROR') {
    return (
      <ErrorState
        title="We can’t load alerts right now"
        description="This does not mean your area is safe. Listen to local radio or call 112 if you are in danger."
        onRetry={onRetry}
      />
    )
  }
  if (!alerts.length) {
    return (
      <p className="text-sm text-salvus-text-secondary">There are no alerts within 25 km of you.</p>
    )
  }
  return (
    <Card padding="none" className="overflow-hidden">
      <ul className="divide-y divide-salvus-border">
        {[...alerts].sort(bySeverity).map((alert) => (
          <li key={alert.id}>
            <AlertRow alert={alert} isNew={!interactions[alert.id]} onRead={onRead} />
          </li>
        ))}
      </ul>
    </Card>
  )
}

const Elsewhere = ({ status, groups, load }) => {
  if (status === 'loading') {
    return <LoadingState variant="skeleton" lines={3} label="Loading alerts elsewhere" />
  }
  if (status === 'failed') {
    return <ErrorState title="We can’t load these alerts right now" onRetry={load} />
  }
  if (status === 'closed') return <Button onClick={load}>Show alerts elsewhere</Button>
  if (!groups.length) return <p className="text-sm">There are no other alerts.</p>
  return (
    <Card padding="none" className="overflow-hidden">
      <ul className="divide-y divide-salvus-border">
        {groups.map(([state, alerts]) => (
          <li key={state}>
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 font-medium hover:bg-salvus-surface-hover">
                {state}
                <span className="ml-auto text-sm font-normal tabular-nums text-salvus-text-secondary">
                  {alerts.length} {alerts.length === 1 ? 'alert' : 'alerts'}
                </span>
              </summary>
              <ul className="divide-y divide-salvus-border border-t border-salvus-border bg-salvus-bg">
                {alerts.map((alert) => (
                  <li key={alert.id}>
                    <AlertRow alert={alert} />
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </Card>
  )
}

const CitizenAlerts = () => {
  const { location } = useLocation()
  const alerts = useAlerts()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const hasLocation = location.latitude != null
  const near = hasLocation ? alerts.alerts : NONE
  const elsewhere = useAlertsElsewhere({
    nearIds: near.map(({ id }) => id),
    isDemoMode: alerts.isDemoMode,
  })
  const { load, status: elsewhereStatus, alerts: elsewhereAlerts } = elsewhere
  // On a phone the country's alerts wait for a tap: they are about 100 kB
  const isWide = useMediaQuery('(min-width: 64rem)')
  const showsCountry = isWide || !hasLocation
  useEffect(() => {
    if (showsCountry && elsewhereStatus === 'closed') load()
  }, [showsCountry, elsewhereStatus, load])
  const onMap = useMemo(() => alertsForMap([...near, ...elsewhereAlerts]), [near, elsewhereAlerts])
  // With nothing near, the country says more than an empty street map
  const frame = useMemo(
    () => (near.length ? areaFrame(location, alertsForMap(near)) : areaFrame(null)),
    [location, near]
  )
  useNow() // Keeps "checked 3m ago" true

  const silent = alerts.sourcesHealth.filter((source) => DOWN.has(source.status))
  const refresh = async () => {
    setIsRefreshing(true)
    await alerts.refreshAlerts(true)
    setIsRefreshing(false)
  }

  return (
    <PortalPage
      title="Alerts"
      action={
        <Button loading={isRefreshing} onClick={refresh}>
          Refresh
        </Button>
      }
    >
      <LocationBar />
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-8">
          <section>
            <h2 className="mb-3 text-h3 font-semibold">Near you</h2>
            {hasLocation ? (
              <Near
                alerts={near}
                status={alerts.status}
                interactions={alerts.userInteractions}
                onRead={alerts.markAsRead}
                onRetry={refresh}
              />
            ) : (
              <p className="text-sm text-salvus-text-secondary">
                Tell us where you are to see the alerts for your area.
              </p>
            )}
          </section>
          <section>
            <h2 className="mb-3 text-h3 font-semibold">Elsewhere</h2>
            <Elsewhere {...elsewhere} />
          </section>
          <p className="text-sm text-salvus-text-secondary">
            {alerts.lastFetchedAt &&
              `${formatRelativeFreshness(alerts.lastFetchedAt, 'Checked')}. `}
            {silent.length > 0 &&
              `No answer from ${silent.map((source) => source.display_name || source.source_name).join(', ')}.`}
          </p>
        </div>
        <div className="space-y-6">
          <SideMap
            label="Map of the alerts. The list holds the same alerts."
            className="h-[calc(100dvh-20rem)] min-h-96"
            userLocation={hasLocation ? location : null}
            hazards={onMap}
            {...frame}
          />
          {hasLocation && alerts.weatherData?.current && (
            <WeatherCard weather={alerts.weatherData} />
          )}
        </div>
      </div>
    </PortalPage>
  )
}

export default CitizenAlerts
