import { useState } from 'react'
import { Button, Modal } from '../ui'

const Row = ({ title, text, children }) => (
  <div className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="mt-0.5 text-sm text-salvus-text-secondary">{text}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
)

/** Everything that fakes or resets data, in one place that only a demo server offers. */
export const DemoToolsDialog = ({ isOpen, onClose, demo, connection }) => {
  const [isConfirmingReset, setIsConfirmingReset] = useState(false)
  const handleClose = () => {
    setIsConfirmingReset(false)
    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      size="lg"
      title="Demo tools"
      description="[SIMULATION] These change practice data only."
    >
      <div className="divide-y divide-salvus-border">
        <Row title="Test SOS" text="Files a practice SOS, as if a citizen had sent it.">
          <Button variant="secondary" disabled={demo.isBusy} onClick={demo.sendTestSos}>
            Send test SOS
          </Button>
        </Row>
        <Row title="Lost connection" text="Cuts live updates for 5 seconds.">
          <Button variant="secondary" onClick={demo.dropConnection}>
            Cut live updates
          </Button>
        </Row>
        <Row
          title="Practice data"
          text="Deletes every incident and puts the original examples back."
        >
          {isConfirmingReset ? (
            <Button
              variant="danger"
              loading={demo.isBusy}
              onClick={async () => {
                await demo.reset()
                setIsConfirmingReset(false)
              }}
            >
              Yes, delete and reset
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => setIsConfirmingReset(true)}>
              Reset data
            </Button>
          )}
        </Row>
        {demo.isDemoMode && (
          <Row title="Sample fallback" text="This browser shows samples if the server is down.">
            <Button variant="secondary" disabled={demo.isBusy} onClick={demo.leave}>
              Turn off
            </Button>
          </Row>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-salvus-border pt-4 text-sm">
        <dt className="text-salvus-text-secondary">Live updates</dt>
        <dd>{connection.status === 'CONNECTED' ? 'Connected' : 'Not connected'}</dd>
        <dt className="text-salvus-text-secondary">Last full refresh</dt>
        <dd className="tabular-nums">
          {connection.lastSync ? new Date(connection.lastSync).toLocaleTimeString() : 'Not yet'}
        </dd>
      </dl>
    </Modal>
  )
}

export default DemoToolsDialog
