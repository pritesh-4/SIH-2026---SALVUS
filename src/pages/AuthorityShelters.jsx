import { useOutletContext } from 'react-router-dom'
import { AuthorityPage } from '../components/authority/AuthorityPage'
import { ShelterPanel } from '../components/authority/ShelterPanel'

export const AuthorityShelters = () => {
  const { shelters, situation } = useOutletContext()
  return (
    <AuthorityPage
      title="Shelters"
      description={`${shelters.totalBedsAvailable} beds free in total.`}
    >
      <ShelterPanel
        liveShelters={shelters.liveShelters}
        isLoading={shelters.isLoadingShelters}
        liveHazards={situation.liveHazards}
        onAdjustBeds={shelters.adjustBeds}
      />
    </AuthorityPage>
  )
}

export default AuthorityShelters
