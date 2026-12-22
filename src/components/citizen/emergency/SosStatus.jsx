import { Check, Phone } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { Button, Card, LinkButton } from '../../ui'

/** What is happening now and the steps so far. */
export const SosStatus = ({ message, steps }) => (
  <Card>
    <div role="status">
      <h2 className="text-h1 font-semibold">{message.title}</h2>
      <p className="mt-1 text-body-lg text-salvus-text-secondary">{message.text}</p>
    </div>
    <ol className="mt-5 space-y-3">
      {steps.map(({ id, label, isDone, time }, index) => (
        <li key={id} className="flex items-center gap-3 text-sm">
          <span
            className={cn(
              'grid h-7 w-7 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular-nums',
              isDone
                ? 'border-salvus-accent bg-salvus-accent text-salvus-on-accent'
                : 'border-salvus-border-strong text-salvus-text-secondary'
            )}
          >
            {isDone ? <Check className="h-4 w-4" aria-hidden="true" /> : index + 1}
          </span>
          <span className={isDone ? 'font-medium' : 'text-salvus-text-secondary'}>
            {label}
            <span className="sr-only">{isDone ? ', done' : ', not yet'}</span>
          </span>
          {time && <span className="ml-auto tabular-nums text-salvus-text-secondary">{time}</span>}
        </li>
      ))}
    </ol>
  </Card>
)

export const SosAdvice = ({ lines }) => (
  <Card>
    <h2 className="text-h3 font-semibold">While you wait</h2>
    <ul className="mt-2 list-disc space-y-1 pl-5 text-body-lg">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  </Card>
)

/** The unit that is coming. `distanceText` is null while its position is not known. */
export const SosUnit = ({ unit, distanceText }) => (
  <Card>
    <h2 className="text-h3 font-semibold">{unit.unit_name}</h2>
    <p className="mt-1 text-sm">
      {[unit.vehicle_type, unit.team_lead && `led by ${unit.team_lead}`].filter(Boolean).join(', ')}
    </p>
    {distanceText && (
      <p className="mt-1 text-sm text-salvus-text-secondary">
        {distanceText} in a straight line. The road is longer.
      </p>
    )}
  </Card>
)

export const SosContacts = ({ contacts }) =>
  contacts.length > 0 && (
    <Card>
      <h2 className="text-h3 font-semibold">Call someone you trust</h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {contacts.map(({ id, name, phone }) => (
          <li key={id}>
            <LinkButton href={`tel:${phone}`} Icon={Phone}>
              {name}
            </LinkButton>
          </li>
        ))}
      </ul>
    </Card>
  )

const CLOSED = {
  resolved: ['is closed', 'A coordinator marked it as resolved.'],
  cancelled: ['is cancelled', 'No team is coming. Send an SOS if you need help.'],
  none: [null, 'If someone is in danger, send one now.'],
}

/** The page once nothing is open: closed, cancelled or never sent. */
export const SosClosed = ({ outcome, noun, onSend }) => {
  const [ending, text] = CLOSED[outcome]
  const title = ending ? `Your ${noun} ${ending}` : 'You have no open SOS'
  return (
    <div className="flex flex-col items-center py-12 text-center">
      <div role="status">
        <h2 className="text-h1 font-semibold">{title}</h2>
        <p className="mt-2 text-body-lg text-salvus-text-secondary">{text}</p>
      </div>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <LinkButton to="/citizen" className="min-h-12">
          Back to Home
        </LinkButton>
        <Button variant="critical" size="lg" onClick={onSend}>
          Send SOS
        </Button>
      </div>
    </div>
  )
}
