import { useOutletContext, useSearchParams } from 'react-router-dom'
import { AssignmentConfirmModal } from '../components/authority/AssignmentConfirmModal'
import { AuthorityMap } from '../components/authority/AuthorityMap'
import { IncidentDetails } from '../components/authority/incident/IncidentDetails'
import { IncidentList } from '../components/authority/incident/IncidentList'
import { Button, EmptyState } from '../components/ui'
import { useIncidentDesk } from '../features/authority/dispatch/useIncidentDesk'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useNow } from '../hooks/useNow'
import { cn } from '../lib/utils'

const ViewSwitch = ({ isMap, onChange }) => (
  <div
    role="group"
    aria-label="View"
    className="grid shrink-0 grid-cols-2 gap-1 border-b border-salvus-border bg-salvus-surface p-2"
  >
    {['List', 'Map'].map((label) => {
      const isActive = isMap === (label === 'Map')
      return (
        <button
          key={label}
          type="button"
          aria-pressed={isActive}
          onClick={() => onChange(label === 'Map')}
          className={cn(
            'min-h-11 cursor-pointer rounded-lg text-sm font-medium',
            isActive
              ? 'bg-salvus-accent-bg text-salvus-accent-text'
              : 'text-salvus-text-secondary hover:bg-salvus-surface-hover'
          )}
        >
          {label}
        </button>
      )
    })}
  </div>
)

/**
 * The incidents screen. The open incident and the phone's map view live in the URL, so Back,
 * a reload and a shared link all work.
 */
export const AuthorityIncidents = () => {
  const { incidents, groups, placeOf, fleet, shelters, situation, demo } = useOutletContext()
  const desk = useIncidentDesk({ incidents, fleet })
  const now = useNow()
  const [searchParams, setSearchParams] = useSearchParams()
  const hasMap = useMediaQuery('(min-width: 1024px)')
  const hasThreeColumns = useMediaQuery('(min-width: 1280px)')

  const { selectedIncident } = incidents
  const openId = searchParams.get('incident')
  const isMapView = searchParams.get('view') === 'map'

  const show = ({ incident = null, view = null }) => {
    const next = new URLSearchParams(searchParams)
    const set = (key, value) => (value ? next.set(key, value) : next.delete(key))
    set('incident', incident)
    set('view', view)
    setSearchParams(next)
  }
  const select = (incident) => show({ incident: incident.id })
  const close = () => show({})

  const list = (
    <IncidentList
      groups={groups}
      selectedId={openId}
      newIncident={incidents.incidents.find((i) => i.id === incidents.newlyArrivedId)}
      isLoading={incidents.isLoading}
      error={incidents.error}
      now={now}
      placeOf={placeOf}
      onSelect={select}
      onRetry={() => incidents.refetch()}
    />
  )

  const map = (
    <AuthorityMap
      incidents={incidents.incidents}
      units={fleet.responderMapPoints}
      shelters={shelters.shelterMapPoints}
      hazards={situation.liveHazards}
      clusters={situation.incidentClusters}
      selectedIncident={selectedIncident}
      route={desk.dispatch.activeRoute}
      onSelectIncident={select}
    />
  )

  let details = null
  if (selectedIncident) {
    details = (
      <IncidentDetails
        key={selectedIncident.id}
        incident={selectedIncident}
        place={placeOf(selectedIncident)}
        desk={desk}
        shelters={shelters.candidateShelters}
        now={now}
        canSimulate={demo.isServerDemo || demo.isDemoMode}
        isFullPanel={!hasThreeColumns}
        onClose={close}
        onShowMap={hasMap ? null : () => show({ incident: openId, view: 'map' })}
      />
    )
  } else if (openId && !incidents.isLoading) {
    details = (
      <EmptyState
        title="This incident is not in the list"
        description="It may have been removed, or the link is wrong."
        action={
          <Button variant="secondary" onClick={close}>
            Show all incidents
          </Button>
        }
      />
    )
  }

  return (
    <>
      {hasMap ? (
        <div className="flex h-full min-h-0">
          {(hasThreeColumns || !details) && (
            <div className="w-90 shrink-0 overflow-y-auto border-r border-salvus-border bg-salvus-surface">
              {list}
            </div>
          )}
          {details && (
            <div
              className={cn(
                'w-105 shrink-0 overflow-y-auto border-salvus-border bg-salvus-surface',
                hasThreeColumns ? 'order-last border-l' : 'border-r'
              )}
            >
              {details}
            </div>
          )}
          <div className="min-w-0 flex-1">{map}</div>
        </div>
      ) : details && !isMapView ? (
        <div className="min-h-full bg-salvus-surface">{details}</div>
      ) : (
        <div className={cn('flex flex-col bg-salvus-surface', isMapView ? 'h-full' : 'min-h-full')}>
          <ViewSwitch isMap={isMapView} onChange={(on) => show({ view: on ? 'map' : null })} />
          {isMapView ? (
            <div className="relative min-h-0 flex-1">
              {map}
              {selectedIncident && (
                <Button
                  variant="primary"
                  className="absolute inset-x-4 bottom-6 z-[400] shadow-md"
                  onClick={() => select(selectedIncident)}
                >
                  Back to {selectedIncident.ticket_id}
                </Button>
              )}
            </div>
          ) : (
            list
          )}
        </div>
      )}

      <AssignmentConfirmModal
        unit={desk.pendingUnit}
        incident={selectedIncident}
        place={selectedIncident && placeOf(selectedIncident)}
        previousUnit={desk.assignedUnit}
        isSending={desk.isSending}
        error={desk.sendError}
        onConfirm={desk.confirmUnit}
        onClose={desk.cancelRequest}
      />
    </>
  )
}

export default AuthorityIncidents
