import { Link } from 'react-router-dom'
import { CircleCheck, Siren, Truck } from 'lucide-react'
import { cn } from '../../lib/utils'
import { hasUnitAssigned } from '../../lib/stateMachine'

const describe = (incident) => {
  if (incident.status === 'RESOLVED') {
    return { tone: 'safe', Icon: CircleCheck, text: 'Your SOS is closed. You are marked safe.' }
  }
  if (hasUnitAssigned(incident.status)) {
    const unit = incident.assigned_responder?.unit_name || 'A rescue team'
    const isThere = incident.status === 'ON_SCENE'
    return {
      tone: 'info',
      Icon: Truck,
      text: isThere ? `${unit} has arrived.` : `${unit} is coming to you.`,
    }
  }
  return { tone: 'critical', Icon: Siren, text: 'Your SOS is active. Help is being arranged.' }
}

const TONES = {
  safe: 'border-salvus-safe-border bg-salvus-safe-bg text-salvus-safe-text',
  info: 'border-salvus-info-border bg-salvus-info-bg text-salvus-info-text',
  critical: 'border-salvus-critical-border bg-salvus-critical-bg text-salvus-critical-text',
}

const ACTION = 'flex min-h-11 shrink-0 items-center px-2 font-semibold underline underline-offset-2'

/** The citizen's open SOS, on top of every page. */
export const ActiveEmergencyBanner = ({ incident, onDismiss }) => {
  if (!incident) return null
  const { tone, Icon, text } = describe(incident)
  return (
    <div className={cn('flex shrink-0 items-center gap-3 border-b px-4 text-sm', TONES[tone])}>
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <p role="status" className="min-w-0 flex-1 font-medium">
        {text}
      </p>
      {incident.status === 'RESOLVED' ? (
        <button type="button" onClick={onDismiss} className={cn(ACTION, 'cursor-pointer')}>
          Dismiss
        </button>
      ) : (
        <Link to={`/citizen/sos?incidentId=${incident.id}`} className={ACTION}>
          Follow it
        </Link>
      )}
    </div>
  )
}

export default ActiveEmergencyBanner
