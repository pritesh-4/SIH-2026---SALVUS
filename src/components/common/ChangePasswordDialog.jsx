import { notify } from '../../lib/notifications'
import { FormDialog } from './FormDialog'

const FIELDS = [
  {
    name: 'current',
    label: 'Current password',
    type: 'password',
    autoComplete: 'current-password',
    required: true,
  },
  {
    name: 'next',
    label: 'New password',
    type: 'password',
    autoComplete: 'new-password',
    minLength: 10,
    required: true,
    helperText: '10 characters or more.',
  },
  {
    name: 'again',
    label: 'New password again',
    type: 'password',
    autoComplete: 'new-password',
    required: true,
    check: ({ next, again }) => (next === again ? null : 'The two new passwords are different'),
  },
]

export const ChangePasswordDialog = ({ onChangePassword, onClose }) => (
  <FormDialog
    title="Change password"
    description="You stay signed in here and are signed out on every other device."
    fields={FIELDS}
    submitLabel="Change password"
    onSubmit={async ({ current, next }) => {
      const result = await onChangePassword(current, next)
      if (result.success) notify({ message: 'Your password is changed', type: 'success' })
      return result
    }}
    onClose={onClose}
  />
)

export default ChangePasswordDialog
