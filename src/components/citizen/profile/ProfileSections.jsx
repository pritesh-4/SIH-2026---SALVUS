import { Pencil, Phone, Plus, Trash2 } from 'lucide-react'
import { bloodGroupLabel, mobilityLabel } from '../../../features/citizen/profile/profileFields'
import { Badge, Button, Card, LinkButton } from '../../ui'

const Section = ({ title, action = null, children }) => (
  <Card>
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-h3 font-semibold">{title}</h2>
      {action}
    </div>
    {children}
  </Card>
)

const Facts = ({ rows }) => (
  <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
    {rows.map(([label, value]) => (
      <div key={label}>
        <dt className="text-salvus-text-secondary">{label}</dt>
        <dd className="wrap-break-word font-medium">{value || 'Not filled in'}</dd>
      </div>
    ))}
  </dl>
)

const EditButton = ({ label, ...props }) => (
  <Button
    leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
    aria-label={label}
    {...props}
  >
    Edit
  </Button>
)

export const PersonSection = ({ profile, isReadOnly, onEdit }) => (
  <Section
    title="About you"
    action={!isReadOnly && <EditButton label="Edit about you" onClick={onEdit} />}
  >
    <Facts
      rows={[
        ['Full name', profile.full_name],
        ['Phone', profile.phone],
        ['Email', profile.email],
        ['Home address', profile.registered_address],
        ['Salvus ID', profile.emergency_id],
      ]}
    />
  </Section>
)

const asText = (list) => (list?.length ? list.join(', ') : 'None listed')

export const MedicalSection = ({ profile, isReadOnly, onEdit }) => (
  <Section
    title="Medical details"
    action={!isReadOnly && <EditButton label="Edit medical details" onClick={onEdit} />}
  >
    <Facts
      rows={[
        ['Blood group', bloodGroupLabel(profile.blood_group)],
        ['Moving around', mobilityLabel(profile.medical_info?.mobilityNote)],
        ['Illnesses', asText(profile.medical_info?.conditions)],
        ['Allergies', asText(profile.medical_info?.allergies)],
        ['Medicines', profile.medications_note || 'None listed'],
      ]}
    />
  </Section>
)

export const ContactsSection = ({ contacts, isReadOnly, onAdd, onEdit, onRemove, onRetry }) => (
  <Section
    title="Emergency contacts"
    action={
      !isReadOnly &&
      contacts && (
        <Button leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />} onClick={onAdd}>
          Add
        </Button>
      )
    }
  >
    {!contacts && (
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <p role="alert">Your contacts could not be loaded.</p>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    )}
    {contacts?.length === 0 && (
      <p className="mt-3 text-sm text-salvus-text-secondary">
        Nobody yet. Add someone we can text when you send an SOS.
      </p>
    )}
    {contacts?.length > 0 && (
      <ul className="mt-2 divide-y divide-salvus-border">
        {contacts.map((contact) => (
          <li key={contact.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <p className="min-w-40 flex-1 text-sm">
              <strong className="mr-2 font-semibold">{contact.name}</strong>
              {contact.is_primary && <Badge>Call first</Badge>}
              <span className="block text-salvus-text-secondary">
                {contact.relationship}, {contact.phone}
              </span>
              <span className="block text-salvus-text-secondary">
                {contact.notify_on_sos ? 'Gets a text when you send an SOS' : 'Gets no text'}
              </span>
            </p>
            <div className="flex gap-1">
              <LinkButton href={`tel:${contact.phone}`} Icon={Phone}>
                Call
              </LinkButton>
              {!isReadOnly && (
                <>
                  <Button
                    variant="quiet"
                    size="icon"
                    aria-label={`Edit ${contact.name}`}
                    onClick={() => onEdit(contact)}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="quiet"
                    size="icon"
                    aria-label={`Remove ${contact.name}`}
                    onClick={() => onRemove(contact)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    )}
  </Section>
)
