import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { PortalPage } from '../components/common/PortalPage'
import { TeamTable } from '../components/authority/TeamTable'
import { FormDialog } from '../components/common/FormDialog'
import { Button, ErrorState, LoadingState } from '../components/ui'
import { editMemberFields, newMemberFields } from '../features/authority/records'
import { useTeam } from '../features/authority/team/useTeam'
import { useAuth } from '../hooks/useAuth'
import { notify } from '../lib/notifications'

export const AuthorityTeam = () => {
  const { fleet } = useOutletContext()
  const { user } = useAuth()
  const { members, isLoading, error, reload, addMember, editMember } = useTeam()
  const [dialog, setDialog] = useState(null) // { kind: 'add' | 'edit' | 'off', member }
  const close = () => setDialog(null)

  const turnOn = async (member) => {
    const result = await editMember(member.id, { is_active: true })
    if (!result.success) notify({ message: result.error.message, type: 'error' })
  }

  let content
  if (isLoading) content = <LoadingState variant="skeleton" lines={5} label="Loading the team" />
  else if (error) {
    content = <ErrorState title="Team not loaded" description={error} onRetry={reload} />
  } else {
    content = (
      <TeamTable
        members={members}
        units={fleet.liveResponders}
        ownId={user?.id}
        onEdit={(member) => setDialog({ kind: 'edit', member })}
        onTurnOff={(member) => setDialog({ kind: 'off', member })}
        onTurnOn={turnOn}
      />
    )
  }

  return (
    <PortalPage
      title="Team"
      description="People who can sign in as staff."
      action={
        <Button variant="primary" onClick={() => setDialog({ kind: 'add' })}>
          Add person
        </Button>
      }
    >
      {content}
      {dialog?.kind === 'add' && (
        <FormDialog
          title="Add a person"
          description="Give them the email and password yourself. Salvus does not send them. If they already have a citizen account, use the same email: it becomes their staff account with this password."
          fields={newMemberFields(fleet.liveResponders)}
          submitLabel="Add person"
          onSubmit={addMember}
          onClose={close}
        />
      )}
      {dialog?.kind === 'edit' && (
        <FormDialog
          title={`Edit ${dialog.member.full_name}`}
          fields={editMemberFields(dialog.member, fleet.liveResponders, user?.id)}
          initial={dialog.member}
          submitLabel="Save changes"
          onSubmit={(changes) => editMember(dialog.member.id, changes)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'off' && (
        <FormDialog
          title={`Turn off ${dialog.member.full_name}?`}
          description="They are signed out everywhere now and cannot sign in until you turn the account on again."
          fields={[]}
          submitLabel="Turn off account"
          submitVariant="danger"
          onSubmit={() => editMember(dialog.member.id, { is_active: false })}
          onClose={close}
        />
      )}
    </PortalPage>
  )
}

export default AuthorityTeam
