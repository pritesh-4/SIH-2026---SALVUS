import { Suspense, useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { Bell, CircleUserRound, FlaskConical, House, Map } from 'lucide-react'
import { ActiveEmergencyBanner } from '../components/citizen/ActiveEmergencyBanner'
import { AccountMenu } from '../components/common/AccountMenu'
import { ChangePasswordDialog } from '../components/common/ChangePasswordDialog'
import { GlobalNotificationBanner } from '../components/common/GlobalNotificationBanner'
import { PortalNav } from '../components/common/PortalNav'
import { NotificationCenter } from '../components/notifications/NotificationCenter'
import { LoadingState } from '../components/ui'
import { useActiveEmergency } from '../features/citizen/useActiveEmergency'
import { useAlerts } from '../hooks/useAlerts'
import { useAuth } from '../hooks/useAuth'
import { useLocation as usePosition } from '../hooks/useLocation'
import { fetchDemoMode } from '../services/api'
import { changePassword } from '../services/authService'

/** On a practice server nobody comes. A person in danger must be able to see that. */
const PracticeStrip = ({ isPracticeServer, showsSamples }) =>
  (isPracticeServer || showsSamples) && (
    <p className="flex shrink-0 items-center gap-2 border-b border-salvus-warning-border bg-salvus-warning-bg px-4 py-1.5 sm:px-6 text-sm text-salvus-warning-text">
      <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        <strong className="font-semibold">[SIMULATION]</strong>{' '}
        {isPracticeServer
          ? 'Practice only, no real team will come. In danger, call 112.'
          : 'Sample alerts are shown.'}
      </span>
    </p>
  )

export const CitizenLayout = () => {
  const { user, logout } = useAuth()
  const { badgeCount, isDemoMode, setIsDemoMode } = useAlerts()
  const { location: position } = usePosition()
  const { pathname } = useLocation()
  const isSosPage = pathname === '/citizen/sos'
  const { incident, dismiss } = useActiveEmergency({ isEnabled: !isSosPage })
  const [isPracticeServer, setIsPracticeServer] = useState(false)
  const [isPasswordOpen, setIsPasswordOpen] = useState(false)

  useEffect(() => {
    fetchDemoMode().then((isDemo) => setIsPracticeServer(isDemo === true))
  }, [])

  const places = [
    { to: '/citizen', label: 'Home', Icon: House, end: true },
    { to: '/citizen/map', label: 'Map', Icon: Map },
    {
      to: '/citizen/alerts',
      label: 'Alerts',
      Icon: Bell,
      count: position.latitude == null ? 0 : badgeCount, // Without a place it is all of India
      countLabel: 'new',
    },
    { to: '/citizen/profile', label: 'Profile', Icon: CircleUserRound },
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
        <Link to="/citizen" className="flex min-h-11 items-center text-lg font-bold">
          Salvus
        </Link>
        <PortalNav places={places} />
        <div className="ml-auto flex items-center gap-1">
          <NotificationCenter />
          <AccountMenu
            name={user?.name}
            demoLabel={isDemoMode ? 'Hide sample alerts' : 'Show sample alerts'}
            onOpenDemoTools={
              isPracticeServer || isDemoMode ? () => setIsDemoMode(!isDemoMode) : null
            }
            onChangePassword={() => setIsPasswordOpen(true)}
            onSignOut={logout}
          />
        </div>
      </header>
      <PracticeStrip isPracticeServer={isPracticeServer} showsSamples={isDemoMode} />
      {!isSosPage && <ActiveEmergencyBanner incident={incident} onDismiss={dismiss} />}

      <main id="main" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto outline-none">
        <Suspense fallback={<LoadingState label="Loading…" />}>
          <Outlet context={{ activeIncident: incident }} />
        </Suspense>
      </main>

      <PortalNav places={places} isBottomBar />

      {isPasswordOpen && (
        <ChangePasswordDialog
          onChangePassword={changePassword}
          onClose={() => setIsPasswordOpen(false)}
        />
      )}
    </div>
  )
}

export default CitizenLayout
