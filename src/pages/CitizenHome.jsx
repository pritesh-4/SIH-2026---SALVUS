import { useCallback, useMemo, useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { Phone, Siren } from 'lucide-react'
import { AreaRisk } from '../components/citizen/AreaRisk'
import { SosDialog } from '../components/citizen/emergency/SosDialog'
import { LocationBar } from '../components/citizen/LocationBar'
import { NearestShelter } from '../components/citizen/NearestShelter'
import { ReportProblemDialog } from '../components/citizen/ReportProblemDialog'
import { TopAlerts } from '../components/citizen/TopAlerts'
import { WeatherCard } from '../components/citizen/WeatherCard'
import { SideMap } from '../components/common/SideMap'
import { Button, Card, LinkButton } from '../components/ui'
import { useAreaStatus } from '../features/citizen/home/useAreaStatus'
import { useAlerts } from '../hooks/useAlerts'
import { useLocation } from '../hooks/useLocation'
import { useNow } from '../hooks/useNow'
import { alertsForMap, areaFrame } from '../lib/areaMap'
import { formatRelativeFreshness } from '../lib/freshness'

const SOS_BUTTON =
  'flex min-h-28 w-full cursor-pointer items-center justify-center gap-4 rounded-2xl bg-salvus-critical px-6 text-salvus-on-accent transition-opacity duration-150 hover:opacity-90'

const SosLabel = ({ title, text }) => (
  <>
    <Siren className="h-10 w-10 shrink-0" aria-hidden="true" />
    <span className="text-left">
      <span className="block text-h1 font-bold">{title}</span>
      <span className="block text-sm font-medium">{text}</span>
    </span>
  </>
)

const CitizenHome = () => {
  const navigate = useNavigate()
  const { activeIncident } = useOutletContext()
  const { location } = useLocation()
  const { hasLocation, isLoading, isChecked, area, checkedAt, shelter, shelters, reload } =
    useAreaStatus()
  const { alerts, status: alertStatus, weatherData } = useAlerts()
  const [dialog, setDialog] = useState(null) // sos, report
  useNow() // Keeps "checked 3m ago" true
  const hazards = useMemo(() => alertsForMap(alerts), [alerts])
  const shelterPins = useMemo(
    () => shelters.map((place) => ({ ...place, category: 'shelter' })),
    [shelters]
  )
  const frame = useMemo(() => areaFrame(location, shelters), [location, shelters])
  const openShelter = useCallback(({ id }) => navigate(`/citizen/map?shelterId=${id}`), [navigate])
  const isSosOpen = activeIncident && activeIncident.status !== 'RESOLVED'

  return (
    <div className="page-frame grid grid-cols-1 gap-4 py-4 md:py-6 lg:grid-cols-[24rem_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[24rem_minmax(0,1fr)_22rem]">
      <h1 className="sr-only">Home</h1>
      <div className="space-y-4 lg:row-span-2 xl:row-span-1">
        <LocationBar />
        {hasLocation && (
          <AreaRisk
            area={area}
            isLoading={isLoading}
            checkedLabel={isChecked && formatRelativeFreshness(checkedAt, 'Checked')}
            onRetry={isChecked ? null : reload}
          />
        )}
        {isSosOpen ? (
          <Link to={`/citizen/sos?incidentId=${activeIncident.id}`} className={SOS_BUTTON}>
            <SosLabel title="Open your SOS" text="See who is coming and what to do" />
          </Link>
        ) : (
          <button type="button" onClick={() => setDialog('sos')} className={SOS_BUTTON}>
            <SosLabel title="Send SOS" text="Someone is in danger. Get a rescue team." />
          </button>
        )}
        <LinkButton href="tel:112" Icon={Phone} className="w-full">
          Call 112
        </LinkButton>
        <NearestShelter shelter={shelter} isLoading={isLoading} hasLocation={hasLocation} />
      </div>

      <SideMap
        label="Map of you, the shelters and the alerts around you"
        className="h-96 xl:h-full xl:min-h-[calc(100dvh-9.5rem)]"
        userLocation={hasLocation ? location : null}
        places={shelterPins}
        hazards={hazards}
        onSelectPlace={openShelter}
        {...frame}
      />

      <div className="space-y-4 lg:col-start-2 xl:col-start-auto">
        <Card>
          <h2 className="text-h3 font-semibold">Seen a problem?</h2>
          <p className="mt-2 text-sm text-salvus-text-secondary">
            Flood water, a blocked road, a fallen wire. Tell the coordinators.
          </p>
          <Button className="mt-4" onClick={() => setDialog('report')}>
            Report a problem
          </Button>
        </Card>
        <TopAlerts alerts={alerts} status={alertStatus} hasLocation={hasLocation} />
        {hasLocation && weatherData?.current && <WeatherCard weather={weatherData} />}
      </div>

      {dialog === 'sos' && (
        <SosDialog
          onClose={() => setDialog(null)}
          onSent={(incident) => navigate(`/citizen/sos?incidentId=${incident.id}`)}
        />
      )}
      {dialog === 'report' && (
        <ReportProblemDialog onClose={() => setDialog(null)} onOpenSos={() => setDialog('sos')} />
      )}
    </div>
  )
}

export default CitizenHome
