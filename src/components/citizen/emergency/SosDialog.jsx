import { useState } from 'react'
import { Phone } from 'lucide-react'
import { SOS_KINDS } from '../../../features/citizen/emergency/sosReport'
import { useSendSos } from '../../../features/citizen/emergency/useSendSos'
import { Alert, Button, Modal } from '../../ui'
import { PointPicker } from '../PointPicker'

const LABELS = { locating: 'Finding you…', sending: 'Sending…', failed: 'Try again' }

/** The last check before an SOS goes out. Mount it while it is open. */
export const SosDialog = ({ onSent, onClose }) => {
  const [kind, setKind] = useState('other')
  const { status, point, setPoint, needsPoint, send } = useSendSos({ onSent })
  const isBusy = status === 'locating' || status === 'sending'

  return (
    <Modal
      isOpen
      onClose={isBusy ? undefined : onClose}
      size="lg"
      title="Send an SOS?"
      description="Rescue coordinators get your position, name and phone number."
      footer={
        <>
          <Button variant="secondary" size="lg" onClick={onClose} disabled={isBusy}>
            Cancel
          </Button>
          <Button
            variant="critical"
            size="lg"
            loading={isBusy}
            disabled={needsPoint && !point}
            onClick={() => send(kind)}
          >
            {LABELS[status] || 'Send SOS now'}
          </Button>
        </>
      }
    >
      {status === 'failed' && (
        <Alert variant="critical" title="Your SOS was not sent">
          Check your connection and try again, or call 112.
        </Alert>
      )}
      {needsPoint && (
        <section aria-label="Your position" className="space-y-3">
          <Alert variant="warning" title="We couldn’t find you by GPS">
            Show us where you are, so the team goes to the right place.
          </Alert>
          <PointPicker value={point} onChange={setPoint} />
        </section>
      )}
      <fieldset disabled={isBusy}>
        <legend className="mb-2 text-sm font-medium">What is happening?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {SOS_KINDS.map(({ value, label }) => (
            <label
              key={value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-salvus-border px-3 text-sm font-medium hover:bg-salvus-surface-hover has-checked:border-salvus-accent has-checked:bg-salvus-info-bg has-focus-visible:outline-2 has-focus-visible:outline-salvus-accent"
            >
              <input
                type="radio"
                name="sos-kind"
                value={value}
                checked={kind === value}
                onChange={() => setKind(value)}
                className="h-4 w-4 accent-salvus-accent"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <a
        href="tel:112"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-salvus-info-text underline underline-offset-2"
      >
        <Phone className="h-4 w-4" aria-hidden="true" />
        No internet? Call 112
      </a>
    </Modal>
  )
}

export default SosDialog
