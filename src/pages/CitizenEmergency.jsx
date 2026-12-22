import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Phone } from 'lucide-react'
import { SosDialog } from '../components/citizen/emergency/SosDialog'
import {
  SosAdvice,
  SosClosed,
  SosContacts,
  SosStatus,
  SosUnit,
} from '../components/citizen/emergency/SosStatus'
import { FormDialog } from '../components/common/FormDialog'
import { SalvusLeafletMap } from '../components/common/SalvusLeafletMap'
import { Alert, Button, Card, LinkButton, LoadingState } from '../components/ui'
import { nounOf, sosAdvice, sosMessage, sosSteps } from '../features/citizen/emergency/sosProgress'
import { useEmergencyState } from '../features/citizen/emergency/useEmergencyState'
import { useAreaName } from '../features/citizen/useAreaName'
import { useNow } from '../hooks/useNow'
import { formatRelativeFreshness } from '../lib/freshness'
import { formatCoordinates } from '../lib/location'
import { hasUnitAssigned } from '../lib/stateMachine'
import { calculateClientDistanceM, formatDistance } from '../services/placesService'

const MOVED_M = 150 // More than a GPS error in a street
const CLOSED_OUTCOME = { RESOLVED: 'resolved', CANCELLED: 'cancelled' }

const distanceBetween = (from, to) =>
  from && to
    ? calculateClientDistanceM(from.latitude, from.longitude, to.latitude, to.longitude)
    : null

const CitizenEmergency = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const [dialog, setDialog] = useState(null) // sos, cancel
  const sos = useEmergencyState(searchParams.get('incidentId'))
  const { currentState, incident, userLocation, rehydrationOutcome } = sos
  const unit = hasUnitAssigned(currentState) ? sos.responder : null
  const noun = nounOf(incident)
  const placeName = useAreaName({
    latitude: incident?.latitude,
    longitude: incident?.longitude,
    coordinates: incident && formatCoordinates(incident.latitude, incident.longitude),
  })
  useNow() // Keeps "2m ago" true

  const outcome = CLOSED_OUTCOME[currentState] || (incident ? null : 'none')
  const isOffline =
    rehydrationOutcome === 'offline_unconfirmed' || sos.connectivityStatus !== 'CONNECTED'
  const movedM = userLocation.source === 'BROWSER' ? distanceBetween(incident, userLocation) : null
  const unitDistanceM = distanceBetween(incident, unit)

  return (
    <div className="page-frame py-4 md:py-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-h2 font-semibold">
          Your {noun}
          {!outcome && incident && (
            <span className="ml-2 text-sm font-normal text-salvus-text-secondary">
              {incident.ticket_id}
            </span>
          )}
        </h1>
        <LinkButton href="tel:112" Icon={Phone}>
          Call 112
        </LinkButton>
      </div>

      {sos.isRehydrating && !incident ? (
        <LoadingState label="Looking for your SOS…" />
      ) : outcome ? (
        <SosClosed outcome={outcome} noun={noun} onSend={() => setDialog('sos')} />
      ) : (
        <>
          {isOffline && !sos.isRehydrating && (
            <Alert variant="warning" title="No connection right now" className="mb-4">
              {rehydrationOutcome === 'offline_unconfirmed'
                ? `We can’t check your ${noun}. `
                : `Your ${noun} stays open. `}
              {sos.lastSyncedAt && `${formatRelativeFreshness(sos.lastSyncedAt, 'Last update')}. `}
              If things get worse, call 112.
            </Alert>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_20rem]">
            <div className="space-y-4">
              <SosStatus
                message={sosMessage(currentState, unit?.unit_name, noun)}
                steps={sosSteps(currentState, incident)}
              />
              {currentState !== 'ON_SCENE' && <SosAdvice lines={sosAdvice(incident.type)} />}
            </div>
            <div className="space-y-4">
              {unit && (
                <SosUnit
                  unit={unit}
                  distanceText={
                    currentState !== 'ON_SCENE' && unitDistanceM != null
                      ? formatDistance(unitDistanceM)
                      : null
                  }
                />
              )}
              <Card padding="none" className="overflow-hidden">
                <div className="isolate h-56 md:h-80 xl:h-[calc(100dvh-27rem)] xl:min-h-80">
                  <SalvusLeafletMap
                    label="Map of your position and the rescue team"
                    center={[incident.latitude, incident.longitude]}
                    fitPoints={[
                      [incident.latitude, incident.longitude],
                      ...(unit?.latitude != null ? [[unit.latitude, unit.longitude]] : []),
                    ]}
                    fitSignal={unit?.unit_name || 'no unit'}
                    userLocation={userLocation}
                    responders={
                      unit
                        ? [
                            {
                              ...unit,
                              name: unit.unit_name,
                              lat: unit.latitude,
                              lng: unit.longitude,
                            },
                          ]
                        : []
                    }
                    showRecenterBtn={false}
                  />
                </div>
                <p className="p-4 text-sm">
                  {movedM > MOVED_M ? (
                    <strong className="font-semibold">
                      You moved. The team goes to the place you sent, {formatDistance(movedM)}. Go
                      back if it is safe, or call 112.
                    </strong>
                  ) : (
                    <>The team goes to {placeName}.</>
                  )}
                </p>
              </Card>
            </div>
            <div className="space-y-4 md:max-xl:col-span-2">
              <SosContacts contacts={sos.emergencyContacts} />
              <Button fullWidth onClick={() => setDialog('cancel')}>
                {noun === 'SOS' ? 'I’m safe, cancel the SOS' : 'Cancel this report'}
              </Button>
            </div>
          </div>
        </>
      )}

      {dialog === 'sos' && (
        <SosDialog
          onClose={() => setDialog(null)}
          onSent={({ id }) => {
            setDialog(null)
            setSearchParams({ incidentId: id }, { replace: true })
          }}
        />
      )}
      {dialog === 'cancel' && (
        <FormDialog
          title={`Cancel your ${noun}?`}
          description={
            noun === 'SOS'
              ? 'The rescue team will turn back. Only do this if everyone is safe.'
              : 'Do this if the problem is gone or you sent it by mistake.'
          }
          fields={[]}
          submitLabel="Yes, cancel it"
          submitVariant="danger"
          onSubmit={sos.cancelEmergency}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}

export default CitizenEmergency
