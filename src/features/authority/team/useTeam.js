import { useCallback, useEffect, useState } from 'react'
import { createAccount, fetchAccounts, updateAccount } from '../../../services/api'

const STAFF_ROLES = ['AUTHORITY', 'RESPONDER']

/** Staff logins. Citizens have accounts too, but they are not part of the team. */
export const useTeam = () => {
  const [result, setResult] = useState(null)

  const load = useCallback(() => fetchAccounts().then(setResult), [])
  useEffect(() => {
    load()
  }, [load])

  const thenReload = async (request) => {
    const saved = await request
    if (saved.success) await load()
    return saved
  }

  return {
    members: (result?.data || []).filter((account) => STAFF_ROLES.includes(account.role)),
    isLoading: result === null,
    error: result && !result.success ? result.error.message : null,
    reload: load,
    addMember: (account) => thenReload(createAccount(account)),
    editMember: (id, changes) => thenReload(updateAccount(id, changes)),
  }
}
