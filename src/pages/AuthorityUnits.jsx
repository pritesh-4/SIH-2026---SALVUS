import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { AuthorityPage } from '../components/authority/AuthorityPage'
import { UnitTable } from '../components/authority/UnitTable'
import { FormDialog } from '../components/common/FormDialog'
import { Button, EmptyState, LoadingState } from '../components/ui'
import { UNIT_FIELDS } from '../features/authority/records'
import { useUrlFilters } from '../hooks/useUrlFilters'

export const AuthorityUnits = () => {
  const { fleet } = useOutletContext()
  const filters = useUrlFilters()
  const [editing, setEditing] = useState(null) // a unit, or {} for a new one
  const units = fleet.liveResponders
  const freeCount = units.filter((unit) => unit.status === 'AVAILABLE').length
  const addButton = (
    <Button variant="primary" onClick={() => setEditing({})}>
      Add unit
    </Button>
  )

  let content
  if (fleet.isLoadingFleet && !units.length) {
    content = <LoadingState variant="skeleton" lines={6} label="Loading units" />
  } else if (!units.length) {
    content = (
      <EmptyState
        title="No units yet"
        description="Add your boats, ambulances and teams. You can then send them to incidents."
      />
    )
  } else {
    content = (
      <UnitTable
        units={units}
        filters={filters}
        onEdit={setEditing}
        onUpdateStatus={fleet.updateStatus}
      />
    )
  }

  return (
    <AuthorityPage
      title="Units"
      description={`${freeCount} of ${units.length} units are free.`}
      action={addButton}
    >
      {content}
      {editing && (
        <FormDialog
          title={editing.id ? `Edit ${editing.unit_name}` : 'Add a unit'}
          fields={UNIT_FIELDS}
          initial={editing.id ? editing : null}
          startAt={units[0] ? [units[0].latitude, units[0].longitude] : null}
          submitLabel={editing.id ? 'Save changes' : 'Add unit'}
          onSubmit={(values) =>
            editing.id ? fleet.editUnit(editing.id, values) : fleet.addUnit(values)
          }
          onClose={() => setEditing(null)}
        />
      )}
    </AuthorityPage>
  )
}

export default AuthorityUnits
