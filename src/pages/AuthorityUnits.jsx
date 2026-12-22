import { useOutletContext } from 'react-router-dom'
import { AuthorityPage } from '../components/authority/AuthorityPage'
import { ResponderPanel } from '../components/authority/ResponderPanel'

export const AuthorityUnits = () => {
  const { fleet } = useOutletContext()
  return (
    <AuthorityPage title="Units" description="Rescue units and what they are doing now.">
      <ResponderPanel
        filteredFleet={fleet.filteredFleet}
        isLoadingFleet={fleet.isLoadingFleet}
        fleetCapabilityFilter={fleet.fleetCapabilityFilter}
        fleetStatusFilter={fleet.fleetStatusFilter}
        selectedResponderDetail={fleet.selectedResponderDetail}
        onCapabilityFilterChange={fleet.setFleetCapabilityFilter}
        onStatusFilterChange={fleet.setFleetStatusFilter}
        onSelectResponderDetail={fleet.setSelectedResponderDetail}
        onCloseResponderDetail={() => fleet.setSelectedResponderDetail(null)}
        onUpdateResponderStatus={fleet.updateStatus}
      />
    </AuthorityPage>
  )
}

export default AuthorityUnits
