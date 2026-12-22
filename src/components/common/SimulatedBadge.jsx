import { FlaskConical, Radio } from 'lucide-react'

/**
 * Visual Data Provenance Badges
 *
 * Explicitly distinguishes simulated background data (mock fleet, mock shelter supply, mock weather)
 * from genuine live database records and real citizen SOS submissions.
 */

export const SimulatedBadge = ({ label = '[SIMULATION]', className = '' }) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-salvus-warning-bg border border-salvus-warning-border text-salvus-warning-text ${className}`}
      title="This dataset is simulated for demonstration and operational context."
    >
      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

export const LiveBadge = ({ label = 'Live', className = '' }) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-medium bg-salvus-safe-bg border border-salvus-safe-border text-salvus-safe-text ${className}`}
      title="This record is stored in the live Salvus database and synced over WebSockets."
    >
      <Radio className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}
