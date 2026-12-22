import { ROLES } from '../../features/authority/records'
import { Badge, Button, EmptyState } from '../ui'
import { RecordTable } from './RecordTable'

export const TeamTable = ({ members, units, ownId, onEdit, onTurnOff, onTurnOn }) => {
  if (!members.length) return <EmptyState title="No staff accounts yet" />

  const work = (member) => {
    const unit = units.find(({ id }) => id === member.responder_id)
    return (
      <>
        <span className="block">{ROLES[member.role]}</span>
        {unit && <span className="block text-salvus-text-secondary">{unit.unit_name}</span>}
      </>
    )
  }
  const columns = [
    {
      header: 'Name',
      cell: (member) => (
        <>
          <span className="block font-semibold">
            {member.full_name}
            {member.id === ownId && ' (you)'}
          </span>
          <span className="block break-all text-salvus-text-secondary">{member.email}</span>
          <span className="mt-1 block md:hidden">{work(member)}</span>
        </>
      ),
    },
    { header: 'Role', wide: true, cell: work },
    {
      header: 'Account',
      cell: (member) => (
        <Badge variant={member.is_active ? 'safe' : 'neutral'}>
          {member.is_active ? 'On' : 'Off'}
        </Badge>
      ),
    },
    {
      header: 'Actions',
      isActions: true,
      cell: (member) => (
        <>
          {member.id !== ownId && (
            <Button
              variant="quiet"
              aria-label={`Turn ${member.is_active ? 'off' : 'on'} the account of ${member.full_name}`}
              onClick={() => (member.is_active ? onTurnOff(member) : onTurnOn(member))}
            >
              {member.is_active ? 'Turn off' : 'Turn on'}
            </Button>
          )}
          <Button
            variant="secondary"
            aria-label={`Edit ${member.full_name}`}
            onClick={() => onEdit(member)}
          >
            Edit
          </Button>
        </>
      ),
    },
  ]
  return <RecordTable caption="Staff accounts" columns={columns} rows={members} />
}

export default TeamTable
