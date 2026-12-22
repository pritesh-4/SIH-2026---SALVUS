import { Link } from 'react-router-dom'
import { CircleCheck, CircleHelp, OctagonAlert, TriangleAlert } from 'lucide-react'
import { cn } from '../../lib/utils'
import { LoadingState } from '../ui'

const TONES = {
  critical: {
    Icon: OctagonAlert,
    box: 'border-salvus-critical-border bg-salvus-critical-bg text-salvus-critical-text',
  },
  warning: {
    Icon: TriangleAlert,
    box: 'border-salvus-warning-border bg-salvus-warning-bg text-salvus-warning-text',
  },
  safe: {
    Icon: CircleCheck,
    box: 'border-salvus-safe-border bg-salvus-safe-bg text-salvus-safe-text',
  },
  neutral: { Icon: CircleHelp, box: 'border-salvus-border bg-salvus-surface' },
}

/** The risk where you are, in one sentence. */
export const AreaRisk = ({ area, isLoading, checkedLabel = null, onRetry = null }) => {
  const { Icon, box } = TONES[area.tone]
  if (isLoading) {
    return (
      <div className="rounded-xl border border-salvus-border bg-salvus-surface p-4">
        <LoadingState variant="skeleton" label="Checking your area" lines={2} />
      </div>
    )
  }
  return (
    <section
      aria-label="Risk in your area"
      className={cn('flex items-start gap-3 rounded-xl border p-4', box)}
    >
      <Icon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p role="status" className="text-h3 font-semibold wrap-break-word">
          {area.sentence}
        </p>
        <p className="mt-1 text-sm text-salvus-text-primary">{area.detail}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 text-sm text-salvus-text-secondary">
          {checkedLabel}
          {area.tone !== 'safe' && !onRetry && (
            <Link
              to="/citizen/alerts"
              className="inline-flex min-h-11 items-center font-semibold text-salvus-text-primary underline underline-offset-2"
            >
              See alerts
            </Link>
          )}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-11 cursor-pointer font-semibold text-salvus-text-primary underline underline-offset-2"
            >
              Check again
            </button>
          )}
        </p>
      </div>
    </section>
  )
}

export default AreaRisk
