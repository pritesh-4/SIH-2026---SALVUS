import { CircleUserRound, FlaskConical, KeyRound, LogOut } from 'lucide-react'
import { usePopover } from '../../hooks/usePopover'
import { ThemeToggle } from '../ui'

const ITEM =
  'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-salvus-text-primary hover:bg-salvus-surface-hover'

export const AccountMenu = ({
  name,
  onOpenDemoTools = null,
  demoLabel = 'Demo tools',
  onChangePassword,
  onSignOut,
}) => {
  const { isOpen, close, toggle, rootRef, triggerRef } = usePopover()

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-expanded={isOpen}
        aria-label="Your account"
        className="grid h-11 w-11 cursor-pointer place-items-center rounded-lg text-salvus-text-secondary hover:bg-salvus-surface-hover hover:text-salvus-text-primary"
      >
        <CircleUserRound className="h-5 w-5" aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full z-50 mt-1 w-72 rounded-xl border border-salvus-border bg-salvus-surface p-2 shadow-lg">
          <p className="px-3 py-2 text-sm">
            <span className="text-salvus-text-secondary">Signed in as</span>
            <strong className="block font-semibold">{name}</strong>
          </p>
          <div className="px-3 py-2">
            <p className="mb-1.5 text-sm text-salvus-text-secondary">Colours</p>
            <ThemeToggle showLabels />
          </div>
          <div className="mt-1 border-t border-salvus-border pt-1">
            {onOpenDemoTools && (
              <button
                type="button"
                className={ITEM}
                onClick={() => {
                  close()
                  onOpenDemoTools()
                }}
              >
                <FlaskConical className="h-4 w-4" aria-hidden="true" />
                {demoLabel}
              </button>
            )}
            <button
              type="button"
              className={ITEM}
              onClick={() => {
                close()
                onChangePassword()
              }}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              Change password
            </button>
            <button type="button" className={ITEM} onClick={onSignOut}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default AccountMenu
