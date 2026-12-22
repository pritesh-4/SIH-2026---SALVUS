import { useState } from 'react'
import { AlarmSound } from '../components/citizen/profile/AlarmSound'
import { OfflinePass } from '../components/citizen/profile/OfflinePass'
import {
  ContactsSection,
  MedicalSection,
  PersonSection,
} from '../components/citizen/profile/ProfileSections'
import { FormDialog } from '../components/common/FormDialog'
import { PortalPage } from '../components/common/PortalPage'
import { Alert, ErrorState, LoadingState } from '../components/ui'
import {
  contactFields,
  MEDICAL_FIELDS,
  PERSON_FIELDS,
  toContactForm,
} from '../features/citizen/profile/profileFields'
import { useCitizenProfile } from '../features/citizen/profile/useCitizenProfile'

const toMedicalForm = (profile) => ({
  blood_group: profile.blood_group || 'UNKNOWN',
  mobility_note: profile.medical_info?.mobilityNote || '',
  conditions: (profile.medical_info?.conditions || []).join(', '),
  allergies: (profile.medical_info?.allergies || []).join(', '),
  medications_note: profile.medications_note || '',
})

const CitizenProfile = () => {
  const me = useCitizenProfile()
  const [dialog, setDialog] = useState(null) // { kind, contact }
  const close = () => setDialog(null)

  if (me.status === 'loading') {
    return (
      <PortalPage title="Profile">
        <LoadingState variant="skeleton" lines={8} label="Loading your profile" />
      </PortalPage>
    )
  }
  if (me.status === 'failed') {
    return (
      <PortalPage title="Profile">
        <ErrorState
          title="We can’t load your profile"
          description="Check your connection. SOS and Call 112 still work from Home."
          onRetry={me.load}
        />
      </PortalPage>
    )
  }

  const { profile, contacts } = me
  const isReadOnly = me.status === 'offline'
  const contact = dialog?.contact

  return (
    <PortalPage title="Profile" description="Rescue teams use this to help you faster.">
      {isReadOnly && (
        <Alert variant="warning" title="No connection" className="mb-4">
          This is the copy saved on your phone on {new Date(me.savedAt).toLocaleString()}. You can
          change it when you are online.
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
        <div className="space-y-4">
          <PersonSection
            profile={profile}
            isReadOnly={isReadOnly}
            onEdit={() => setDialog({ kind: 'person' })}
          />
          <MedicalSection
            profile={profile}
            isReadOnly={isReadOnly}
            onEdit={() => setDialog({ kind: 'medical' })}
          />
        </div>
        <div className="space-y-4">
          <ContactsSection
            contacts={contacts}
            isReadOnly={isReadOnly}
            onAdd={() => setDialog({ kind: 'add' })}
            onEdit={(chosen) => setDialog({ kind: 'edit', contact: chosen })}
            onRemove={(chosen) => setDialog({ kind: 'remove', contact: chosen })}
            onRetry={me.load}
          />
        </div>
        <div className="space-y-4 max-xl:md:col-span-2">
          <OfflinePass
            pass={me.pass}
            status={me.passStatus}
            isReadOnly={isReadOnly}
            keepsOffline={me.keepsOffline}
            onSave={me.savePass}
            onChangeKeepsOffline={me.setKeepsOffline}
          />
          <AlarmSound />
        </div>
      </div>

      {dialog?.kind === 'person' && (
        <FormDialog
          title="About you"
          fields={PERSON_FIELDS}
          initial={profile}
          onSubmit={me.savePerson}
          onClose={close}
        />
      )}
      {dialog?.kind === 'medical' && (
        <FormDialog
          title="Medical details"
          fields={MEDICAL_FIELDS}
          initial={toMedicalForm(profile)}
          onSubmit={me.saveMedical}
          onClose={close}
        />
      )}
      {dialog?.kind === 'add' && (
        <FormDialog
          title="Add a contact"
          fields={contactFields()}
          submitLabel="Add contact"
          onSubmit={me.addContact}
          onClose={close}
        />
      )}
      {dialog?.kind === 'edit' && (
        <FormDialog
          title={`Edit ${contact.name}`}
          fields={contactFields(contact.relationship)}
          initial={toContactForm(contact)}
          onSubmit={(values) => me.saveContact(contact.id, values)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'remove' && (
        <FormDialog
          title={`Remove ${contact.name}?`}
          description="They will get no text when you send an SOS."
          fields={[]}
          submitLabel="Remove"
          submitVariant="danger"
          onSubmit={() => me.removeContact(contact.id)}
          onClose={close}
        />
      )}
    </PortalPage>
  )
}

export default CitizenProfile
