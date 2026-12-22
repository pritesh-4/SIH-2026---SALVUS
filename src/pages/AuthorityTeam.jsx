import { useOutletContext } from 'react-router-dom'
import { AuthorityPage } from '../components/authority/AuthorityPage'
import { Badge, Card, EmptyState, ErrorState, LoadingState } from '../components/ui'
import { useTeam } from '../features/authority/team/useTeam'

const ROLES = { AUTHORITY: 'Dispatcher', RESPONDER: 'Rescue team' }

export const AuthorityTeam = () => {
  const { fleet } = useOutletContext()
  const { members, isLoading, error, reload } = useTeam()
  const unitName = (id) => fleet.liveResponders.find((unit) => unit.id === id)?.unit_name

  let content
  if (isLoading) content = <LoadingState variant="skeleton" lines={5} label="Loading the team" />
  else if (error) {
    content = <ErrorState title="Team not loaded" description={error} onRetry={reload} />
  } else if (!members.length) content = <EmptyState title="No staff accounts yet" />
  else {
    content = (
      <Card padding="none">
        <ul className="divide-y divide-salvus-border">
          {members.map((member) => (
            <li key={member.id} className="flex items-center justify-between gap-4 p-4 text-sm">
              <div className="min-w-0">
                <p className="font-semibold">{member.full_name}</p>
                <p className="truncate text-salvus-text-secondary">{member.email}</p>
              </div>
              <div className="shrink-0 text-right">
                <p>{ROLES[member.role]}</p>
                {member.responder_id && (
                  <p className="text-salvus-text-secondary">{unitName(member.responder_id)}</p>
                )}
                {!member.is_active && <Badge variant="neutral">Turned off</Badge>}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    )
  }

  return (
    <AuthorityPage title="Team" description="People who can sign in as staff.">
      {content}
    </AuthorityPage>
  )
}

export default AuthorityTeam
