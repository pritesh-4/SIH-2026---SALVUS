import { useState } from 'react'
import { bloodGroupLabel, mobilityLabel } from '../../../features/citizen/profile/profileFields'
import { Alert, Button, Card, Modal, Toggle } from '../../ui'

const Line = ({ label, children }) =>
  children && (
    <div>
      <dt className="text-sm text-salvus-text-secondary">{label}</dt>
      <dd className="text-h3 font-semibold wrap-break-word">{children}</dd>
    </div>
  )

const contactLine = (contact) =>
  contact && (
    <a href={`tel:${contact.phone}`} className="underline underline-offset-2">
      {contact.name}, {contact.relation}, {contact.phone}
    </a>
  )

/** The pass, large enough for a rescuer to read from the owner's phone. */
const PassDialog = ({ pass, onClose }) => (
  <Modal
    isOpen
    onClose={onClose}
    title={pass.fullName}
    description="For rescuers. This works without internet."
    footer={<Button onClick={onClose}>Close</Button>}
  >
    <dl className="space-y-3">
      <Line label="Blood group">{bloodGroupLabel(pass.bloodGroup)}</Line>
      <Line label="Allergies">{pass.allergies.join(', ')}</Line>
      <Line label="Illnesses">{pass.conditions.join(', ')}</Line>
      <Line label="Medicines">{pass.medicationsNote}</Line>
      <Line label="Moving around">{pass.mobilityNote && mobilityLabel(pass.mobilityNote)}</Line>
      <Line label="Call first">{contactLine(pass.primaryContact)}</Line>
      <Line label="Then call">{contactLine(pass.secondaryContact)}</Line>
      <Line label="Home address">{pass.registeredAddress}</Line>
      <Line label="Salvus ID">{pass.emergencyId}</Line>
    </dl>
  </Modal>
)

const STATUS_TEXT = {
  SAVED: 'Saved on this device and up to date.',
  NEEDS_UPDATE: 'Your details changed since you saved it. Save it again.',
  NOT_SAVED: 'Not saved yet. Rescuers can read it on your device without internet.',
}

/** A copy of the medical details and contacts on this device, for when nothing is online. */
export const OfflinePass = ({
  pass,
  status,
  isReadOnly,
  keepsOffline,
  onSave,
  onChangeKeepsOffline,
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState(null)

  const save = () =>
    setError(onSave() ? null : 'This device did not let us save it. Free some storage.')
  const change = async (value) => {
    setIsSaving(true)
    const result = await onChangeKeepsOffline(value)
    setError(result.success ? null : 'That was not saved. Try again.')
    setIsSaving(false)
  }

  return (
    <Card>
      <h2 className="text-h3 font-semibold">Emergency pass</h2>
      <p role="status" className="mt-2 text-sm text-salvus-text-secondary">
        {keepsOffline ? STATUS_TEXT[status] : 'Turned off. Nothing is kept on this device.'}
      </p>
      {error && (
        <Alert variant="critical" className="mt-3">
          {error}
        </Alert>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!isReadOnly && keepsOffline && status !== 'SAVED' && (
          <Button variant="primary" onClick={save}>
            Save on this device
          </Button>
        )}
        {pass && <Button onClick={() => setIsOpen(true)}>Show the pass</Button>}
      </div>
      {!isReadOnly && (
        <Toggle
          className="mt-4 border-t border-salvus-border pt-4"
          label="Keep my details on this device"
          description="Turn this off on a shared device. It deletes the saved copy."
          checked={keepsOffline}
          disabled={isSaving}
          onChange={change}
        />
      )}
      {isOpen && <PassDialog pass={pass} onClose={() => setIsOpen(false)} />}
    </Card>
  )
}

export default OfflinePass
