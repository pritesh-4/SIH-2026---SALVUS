import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { PortalPage } from '../components/common/PortalPage'
import { ShelterTable } from '../components/authority/ShelterTable'
import { FormDialog } from '../components/common/FormDialog'
import { WithSideMap } from '../components/common/SideMap'
import { Button, EmptyState, LoadingState } from '../components/ui'
import {
  EDIT_SHELTER_FIELDS,
  NEW_SHELTER_FIELDS,
  bedFieldsFor,
  shelterFormValues,
} from '../features/authority/records'
import { useUrlFilters } from '../hooks/useUrlFilters'

export const AuthorityShelters = () => {
  const { shelters, situation } = useOutletContext()
  const filters = useUrlFilters()
  const [dialog, setDialog] = useState(null) // { kind: 'add' | 'edit' | 'beds', shelter }
  const list = shelters.liveShelters
  const close = () => setDialog(null)

  let content
  if (shelters.isLoadingShelters && !list.length) {
    content = <LoadingState variant="skeleton" lines={6} label="Loading shelters" />
  } else if (!list.length) {
    content = (
      <EmptyState
        title="No shelters yet"
        description="Add the first one. Citizens then see it on their map."
      />
    )
  } else {
    content = (
      <WithSideMap
        label="Map of your shelters and the hazards. The table holds the same shelters."
        center={null}
        shelters={shelters.shelterMapPoints}
        hazards={situation.liveHazards}
        fitPoints={shelters.shelterMapPoints.map(({ lat, lng }) => [lat, lng])}
      >
        <ShelterTable
          shelters={list}
          hazards={situation.liveHazards}
          filters={filters}
          onEdit={(shelter) => setDialog({ kind: 'edit', shelter })}
          onUpdateBeds={(shelter) => setDialog({ kind: 'beds', shelter })}
        />
      </WithSideMap>
    )
  }

  return (
    <PortalPage
      title="Shelters"
      description={`${shelters.totalBedsAvailable} beds free in total.`}
      action={
        <Button variant="primary" onClick={() => setDialog({ kind: 'add' })}>
          Add shelter
        </Button>
      }
    >
      {content}
      {dialog?.kind === 'add' && (
        <FormDialog
          title="Add a shelter"
          description="Citizens see it on their map as soon as you save."
          fields={NEW_SHELTER_FIELDS}
          startAt={list[0] ? [list[0].latitude, list[0].longitude] : null}
          submitLabel="Add shelter"
          onSubmit={shelters.addShelter}
          onClose={close}
        />
      )}
      {dialog?.kind === 'edit' && (
        <FormDialog
          title={`Edit ${dialog.shelter.name}`}
          fields={EDIT_SHELTER_FIELDS}
          initial={shelterFormValues(dialog.shelter)}
          submitLabel="Save changes"
          onSubmit={(changes) => shelters.editShelter(dialog.shelter.id, changes)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'beds' && (
        <FormDialog
          title="Update beds"
          description={dialog.shelter.name}
          fields={bedFieldsFor(dialog.shelter)}
          initial={dialog.shelter}
          submitLabel="Save beds"
          onSubmit={(changes) => shelters.editShelter(dialog.shelter.id, changes)}
          onClose={close}
        />
      )}
    </PortalPage>
  )
}

export default AuthorityShelters
