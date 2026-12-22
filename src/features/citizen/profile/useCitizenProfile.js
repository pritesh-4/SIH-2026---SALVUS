import { useCallback, useEffect, useState } from 'react'
import {
  checkPassStatus,
  createEmergencyContact,
  deleteEmergencyContact,
  fetchCitizenProfile,
  fetchEmergencyContacts,
  fetchPrivacySettings,
  getCachedProfileSnapshot,
  getOfflinePassLocal,
  saveOfflinePassLocal,
  saveProfileSnapshotLocal,
  updateCitizenProfile,
  updateEmergencyContact,
  updateMedicalInfo,
  updatePrivacySettings,
} from '../../../services/profileService'
import { fromContactForm } from './profileFields'

const asPassContact = (contact) =>
  contact ? { name: contact.name, phone: contact.phone, relation: contact.relationship } : null

/** What a rescuer needs to know, as it is kept on the phone. */
const toPass = (profile, contacts) => {
  const first = contacts.find((contact) => contact.is_primary) || contacts[0]
  return {
    emergencyId: profile.emergency_id,
    fullName: profile.full_name,
    bloodGroup: profile.blood_group,
    phone: profile.phone,
    registeredAddress: profile.registered_address,
    primaryContact: asPassContact(first),
    secondaryContact: asPassContact(contacts.find((contact) => contact.id !== first?.id)),
    conditions: profile.medical_info?.conditions || [],
    allergies: profile.medical_info?.allergies || [],
    mobilityNote: profile.medical_info?.mobilityNote || null,
    medicationsNote: profile.medications_note || null,
  }
}

const keepsOffline = (settings) =>
  settings.find(({ id }) => id === 'offline_cache')?.value !== false

/** The citizen's own data. Without a connection it falls back to the copy on this phone. */
export const useCitizenProfile = () => {
  const [data, setData] = useState(null) // { profile, contacts, settings }
  const [status, setStatus] = useState('loading') // loading, ready, offline, failed
  const [pass, setPass] = useState(getOfflinePassLocal)

  const load = useCallback(async () => {
    const [profile, contacts, settings] = await Promise.all([
      fetchCitizenProfile(),
      fetchEmergencyContacts(),
      fetchPrivacySettings(),
    ])
    if (profile.success) {
      const next = {
        profile: profile.data,
        contacts: contacts.success ? contacts.data : null, // null: not loaded, unlike "none"
        settings: settings.success ? settings.data : [],
      }
      setData(next)
      setStatus('ready')
      if (contacts.success && settings.success && keepsOffline(next.settings)) {
        saveProfileSnapshotLocal(next.profile, next.contacts, next.settings)
      }
      return
    }
    const copy = getCachedProfileSnapshot()
    setData(copy && { ...copy, savedAt: copy.cachedAt })
    setStatus(copy ? 'offline' : 'failed')
  }, [])

  useEffect(() => {
    // Every setState in load happens after an await
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  /** Save, then read everything again: the pass and the other sections depend on it. */
  const saving =
    (request) =>
    async (...args) => {
      const result = await request(...args)
      if (result.success) await load()
      return result
    }

  const setKeepsOffline = async (value) => {
    const result = await updatePrivacySettings([{ id: 'offline_cache', value }])
    if (result.success) {
      setPass(getOfflinePassLocal()) // Turning it off deletes the copy
      await load()
    }
    return result
  }

  return {
    ...data,
    status,
    load,
    pass,
    passStatus: data ? checkPassStatus(data.profile, data.contacts) : 'NOT_SAVED',
    keepsOffline: keepsOffline(data?.settings || []),
    setKeepsOffline,
    savePass: () => {
      const isSaved = saveOfflinePassLocal(toPass(data.profile, data.contacts || []))
      setPass(getOfflinePassLocal())
      return isSaved
    },
    savePerson: saving(updateCitizenProfile),
    saveMedical: saving(updateMedicalInfo),
    addContact: saving((values) => createEmergencyContact(fromContactForm(values))),
    saveContact: saving((id, values) => updateEmergencyContact(id, fromContactForm(values))),
    removeContact: saving(deleteEmergencyContact),
  }
}
