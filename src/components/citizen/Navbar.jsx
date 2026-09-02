import { NavLink, Link } from 'react-router-dom'
import { CitizenThemeToggle } from '../ui'
import { useAuth } from '../../hooks/useAuth'
import { NotificationCenter } from '../notifications/NotificationCenter'

export const Navbar = ({ unreadAlertsCount = 0 }) => {
  const { user, logout } = useAuth()

  const navItems = [
    { id: 'home', label: 'Home', path: '/citizen', end: true },
    { id: 'map', label: 'Map', path: '/citizen/map' },
    {
      id: 'alerts',
      label: 'Alerts',
      path: '/citizen/alerts',
      badge: Math.max(0, Number(unreadAlertsCount) || 0),
    },
    { id: 'profile', label: 'Profile', path: '/citizen/profile' },
  ]

  return (
    <header className="w-full border-b border-salvus-border bg-salvus-surface/90 backdrop-blur-md sticky top-0 z-50 transition-colors">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 h-16 flex items-center justify-between gap-4">
        {/* Brand */}
        <Link to="/citizen" className="flex items-center gap-2 group">
          <span className="text-salvus-text-primary font-extrabold text-lg tracking-wide group-hover:text-salvus-info transition-colors">
            SALVUS
          </span>
          <span className="text-[11px] font-semibold text-salvus-text-muted tracking-wide">
            Citizen
          </span>
        </Link>

        {/* Center Nav Pills (Desktop) */}
        <nav
          aria-label="Main Navigation"
          className="hidden md:flex items-center bg-salvus-muted border border-salvus-border rounded-full p-1 shadow-inner"
        >
          {navItems.map((item) => (
            <NavLink
              key={item.id}
              to={item.path}
              end={item.end}
              aria-label={
                item.badge > 0
                  ? `${item.label} (${item.badge} unread active alert${item.badge === 1 ? '' : 's'})`
                  : item.label
              }
              className={({ isActive }) =>
                `px-5 py-1.5 rounded-full text-xs font-medium transition-all duration-150 flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-salvus-surface text-salvus-text-primary shadow-xs font-semibold'
                    : 'text-salvus-text-secondary hover:text-salvus-text-primary'
                }`
              }
            >
              <span>{item.label}</span>
              {item.badge > 0 && (
                <span
                  className="h-4 min-w-4 px-1 rounded-full bg-salvus-critical text-[10px] font-bold text-white flex items-center justify-center"
                  aria-hidden="true"
                >
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Right Section: Theme Toggle, Live Status & User Profile / Logout */}
        <div className="flex items-center gap-2.5 sm:gap-3.5 text-xs">
          {/* Operational Notification Center */}
          <NotificationCenter align="right" />

          {/* Theme Toggle for Citizens */}
          <CitizenThemeToggle />

          {/* Calm Live Indicator */}
          <div className="hidden sm:flex items-center gap-1.5 font-semibold text-salvus-safe">
            <span className="inline-flex h-2 w-2 rounded-full bg-salvus-safe"></span>
            <span className="text-[11px] tracking-wide">LIVE</span>
          </div>

          {/* Authenticated Citizen Badge & Logout Button */}
          {user && (
            <div className="flex items-center gap-2 pl-2 border-l border-salvus-border">
              <span className="hidden lg:inline text-[11px] font-medium text-salvus-text-secondary">
                {user.name}
              </span>
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-salvus-surface hover:bg-salvus-surface-hover border border-salvus-border text-salvus-text-secondary hover:text-salvus-critical text-xs font-semibold transition-colors shadow-xs cursor-pointer"
                title="Sign out of Salvus"
              >
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

export default Navbar
