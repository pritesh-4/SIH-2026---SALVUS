import { Suspense, useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { ClipboardList, FlaskConical, House, TriangleAlert, Truck, UsersRound } from 'lucide-react'
import { DemoToolsDialog } from '../components/authority/DemoToolsDialog'
import { AccountMenu } from '../components/common/AccountMenu'
import { ChangePasswordDialog } from '../components/common/ChangePasswordDialog'
import { GlobalNotificationBanner } from '../components/common/GlobalNotificationBanner'
import { PortalNav } from '../components/common/PortalNav'
import { LiveBadge } from '../components/common/SimulatedBadge'
import { NotificationCenter } from '../components/notifications/NotificationCenter'
import { LoadingState } from '../components/ui'
import { useAuthorityWorkspace } from '../features/authority/useAuthorityWorkspace'
import { useAuth } from '../hooks/useAuth'
import { changePassword } from '../services/authService'

/** Tells the dispatcher when the screen is not live, real data. Silent when it is. */
const DataStatusStrip = ({ status, onRefresh }) => {
  if (status.kind === 'live') return null
  const isProblem = status.kind === 'problem'
  const Icon = isProblem ? TriangleAlert : FlaskConical
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-2 border-b border-salvus-warning-border bg-salvus-warning-bg px-4 py-1.5 sm:px-6 text-sm text-salvus-warning-text"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        <strong className="font-semibold">{status.label}</strong> {status.detail}
      </p>
      {isProblem && (
        <button
          type="button"
          onClick={onRefresh}
          className="-my-1 min-h-9 shrink-0 cursor-pointer rounded-lg px-2 font-semibold underline underline-offset-2"
        >
          Refresh now
        </button>
      )}
    </div>
  )
}

export const AuthorityLayout = () => {
  const { user, logout } = useAuth()
  const workspace = useAuthorityWorkspace()
  const [isDemoToolsOpen, setIsDemoToolsOpen] = useState(false)
  const [isPasswordOpen, setIsPasswordOpen] = useState(false)
  const { dataStatus, demo, groups, incidents, refreshAll } = workspace
  const places = [
    {
      to: '/authority',
      label: 'Incidents',
      Icon: ClipboardList,
      end: true,
      count: groups.needsAction.length,
      countLabel: 'need action',
    },
    { to: '/authority/units', label: 'Units', Icon: Truck },
    { to: '/authority/shelters', label: 'Shelters', Icon: House },
    { to: '/authority/hazards', label: 'Hazards', Icon: TriangleAlert },
    { to: '/authority/team', label: 'Team', Icon: UsersRound },
  ]

  return (
    <div className="flex h-dvh flex-col bg-salvus-bg text-salvus-text-primary">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-salvus-surface focus:px-4 focus:py-3"
      >
        Skip to content
      </a>
      <GlobalNotificationBanner />

      <header className="relative z-40 flex h-14 shrink-0 items-center gap-4 border-b border-salvus-border bg-salvus-surface px-4 sm:px-6">
        <Link to="/authority" className="flex min-h-11 items-center text-lg font-bold">
          Salvus
        </Link>
        <PortalNav places={places} />
        <div className="ml-auto flex items-center gap-1">
          {dataStatus.kind === 'live' && demo.isServerDemo !== null && <LiveBadge />}
          <NotificationCenter />
          <AccountMenu
            name={user?.name}
            onOpenDemoTools={
              demo.isServerDemo || demo.isDemoMode ? () => setIsDemoToolsOpen(true) : null
            }
            onChangePassword={() => setIsPasswordOpen(true)}
            onSignOut={logout}
          />
        </div>
      </header>
      <DataStatusStrip status={dataStatus} onRefresh={refreshAll} />

      <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto outline-none">
        <Suspense fallback={<LoadingState label="Loading…" />}>
          <Outlet context={workspace} />
        </Suspense>
      </main>

      <PortalNav places={places} isBottomBar />

      {isPasswordOpen && (
        <ChangePasswordDialog
          onChangePassword={changePassword}
          onClose={() => setIsPasswordOpen(false)}
        />
      )}
      <DemoToolsDialog
        isOpen={isDemoToolsOpen}
        onClose={() => setIsDemoToolsOpen(false)}
        demo={demo}
        connection={{
          status: incidents.connectivityStatus,
          lastSync: incidents.lastSynchronizedAt,
        }}
      />
    </div>
  )
}

export default AuthorityLayout
