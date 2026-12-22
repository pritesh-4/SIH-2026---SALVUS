import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import {
  formatKm,
  getCapabilityLabel,
  getStatusBadge,
} from '../../../features/authority/incidents/incidentUtils'
import { SimulatedBadge } from '../../common/SimulatedBadge'
import { Badge, Button } from '../../ui'
import { UnitPicker } from './UnitPicker'

const NEXT_ACTIONS = {
  ASSIGNED: { status: 'EN_ROUTE', label: 'Mark on the way', done: 'is on the way' },
  EN_ROUTE: { status: 'ON_SCENE', label: 'Mark arrived', done: 'has arrived' },
  NEARBY: { status: 'ON_SCENE', label: 'Mark arrived', done: 'has arrived' },
  ON_SCENE: { status: 'AVAILABLE', label: 'Mark resolved' },
}

const SPEEDS = [1, 2, 5]

const DriveSimulation = ({ simulation }) => (
  <div className="flex flex-wrap items-center gap-2 border-t border-salvus-border pt-3">
    <SimulatedBadge />
    <Button variant="quiet" size="sm" onClick={simulation.toggle}>
      {simulation.isRunning ? 'Stop the drive' : 'Simulate the drive'}
    </Button>
    {simulation.isRunning && (
      <div role="group" aria-label="Speed" className="flex">
        {SPEEDS.map((speed) => (
          <button
            key={speed}
            type="button"
            aria-pressed={simulation.speed === speed}
            onClick={() => simulation.setSpeed(speed)}
            className="min-h-9 min-w-9 cursor-pointer rounded-lg text-sm aria-pressed:bg-salvus-accent-bg aria-pressed:font-semibold aria-pressed:text-salvus-accent-text"
          >
            {speed}x
          </button>
        ))}
      </div>
    )}
  </div>
)

/** Steps 3 and 4: follow the unit, then close the incident once it is done. */
export const TrackStep = ({ incident, desk, canSimulate }) => {
  const [isChanging, setIsChanging] = useState(false)
  const { assignedUnit, dispatch, simulation } = desk
  const action = NEXT_ACTIONS[incident.status]
  const canChangeUnit = incident.status !== 'ON_SCENE'
  const route = dispatch.activeRoute
  const shift = canChangeUnit ? dispatch.recommendationShift : null

  if (!assignedUnit) {
    return (
      <p className="text-sm text-salvus-text-secondary">
        The unit on this incident could not be loaded. Refresh the page to try again.
      </p>
    )
  }

  const status = getStatusBadge(incident.status)
  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-start justify-between gap-3">
          <p className="text-base font-semibold">{assignedUnit.unit_name}</p>
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {canChangeUnit && route && (
            <>
              <dt className="text-salvus-text-secondary">Arrives in</dt>
              <dd className="font-medium tabular-nums">
                {route.etaFormatted || 'not known'}
                {route.distanceKm != null && `, ${formatKm(route.distanceKm)} to go`}
              </dd>
            </>
          )}
          <dt className="text-salvus-text-secondary">Type</dt>
          <dd>{getCapabilityLabel(assignedUnit.capability)}</dd>
          <dt className="text-salvus-text-secondary">Leader</dt>
          <dd>{assignedUnit.team_lead || 'Not set'}</dd>
          <dt className="text-salvus-text-secondary">Radio</dt>
          <dd>{assignedUnit.radio_channel || 'Not set'}</dd>
        </dl>
      </div>

      {shift && !isChanging && (
        <div className="rounded-lg bg-salvus-warning-bg p-3 text-sm text-salvus-warning-text">
          <p className="flex gap-2">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {shift.reason}
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => desk.requestUnit(shift.newCandidate)}
            >
              Switch unit
            </Button>
            <Button variant="quiet" size="sm" onClick={dispatch.dismissRecommendationShift}>
              Keep this one
            </Button>
          </div>
        </div>
      )}

      {isChanging ? (
        <div className="space-y-2 border-t border-salvus-border pt-4">
          <UnitPicker
            units={dispatch.candidateList.filter((unit) => unit.id !== assignedUnit.id)}
            isLoading={dispatch.isLoadingCandidates}
            error={dispatch.candidatesError}
            onChoose={desk.requestUnit}
            onPreview={dispatch.previewUnit}
            onRetry={dispatch.refreshCandidates}
          />
          <Button variant="quiet" fullWidth onClick={() => setIsChanging(false)}>
            Keep {assignedUnit.unit_name}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            className="grow"
            loading={desk.isAdvancing}
            onClick={() =>
              desk.advanceUnit(
                action.status,
                action.done
                  ? `${assignedUnit.unit_name} ${action.done}`
                  : `${incident.ticket_id} is resolved`
              )
            }
          >
            {action.label}
          </Button>
          {canChangeUnit && (
            <Button variant="secondary" onClick={() => setIsChanging(true)}>
              Send a different unit
            </Button>
          )}
        </div>
      )}

      {canSimulate && canChangeUnit && <DriveSimulation simulation={simulation} />}
    </div>
  )
}

export default TrackStep
