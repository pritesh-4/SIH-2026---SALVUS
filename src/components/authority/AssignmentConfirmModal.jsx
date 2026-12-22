import { TriangleAlert } from 'lucide-react'
import { formatKm, getTypeLabel } from '../../features/authority/incidents/incidentUtils'
import { Button, Modal } from '../ui'

/** The last check before a unit moves. A person always confirms. */
export const AssignmentConfirmModal = ({
  unit,
  incident,
  place,
  previousUnit = null,
  isSending = false,
  error = null,
  onConfirm,
  onClose,
}) => (
  <Modal
    isOpen={Boolean(unit)}
    onClose={() => !isSending && onClose()}
    title={previousUnit ? `Switch to ${unit?.unit_name}?` : `Send ${unit?.unit_name}?`}
    footer={
      <>
        <Button variant="secondary" disabled={isSending} onClick={onClose}>
          Go back
        </Button>
        <Button variant="primary" loading={isSending} onClick={onConfirm}>
          {previousUnit ? 'Switch unit' : 'Send unit'}
        </Button>
      </>
    }
  >
    {unit && incident && (
      <>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-salvus-text-secondary">To</dt>
          <dd>
            {getTypeLabel(incident.type)}, {place || incident.location_name || 'place not known'}
          </dd>
          <dt className="text-salvus-text-secondary">Leader</dt>
          <dd>{unit.team_lead || 'Not set'}</dd>
          <dt className="text-salvus-text-secondary">Arrives in</dt>
          <dd className="tabular-nums">
            {unit.eta_formatted || 'not known'}
            {unit.distance_km != null && `, ${formatKm(unit.distance_km)}`}
          </dd>
        </dl>
        {previousUnit && (
          <p className="text-sm">{previousUnit.unit_name} will be called back and is free again.</p>
        )}
        {error && (
          <p
            role="alert"
            className="flex gap-2 rounded-lg bg-salvus-critical-bg p-3 text-sm text-salvus-critical-text"
          >
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
      </>
    )}
  </Modal>
)

export default AssignmentConfirmModal
