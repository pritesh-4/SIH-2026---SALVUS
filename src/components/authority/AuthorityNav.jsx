import { NavLink } from 'react-router-dom'
import { ClipboardList, House, TriangleAlert, Truck, UsersRound } from 'lucide-react'
import { cn } from '../../lib/utils'

const PLACES = [
  { to: '/authority', label: 'Incidents', Icon: ClipboardList, end: true },
  { to: '/authority/units', label: 'Units', Icon: Truck },
  { to: '/authority/shelters', label: 'Shelters', Icon: House },
  { to: '/authority/hazards', label: 'Hazards', Icon: TriangleAlert },
  { to: '/authority/team', label: 'Team', Icon: UsersRound },
]

/** The five places of the authority portal: in the top bar, or along the bottom on a phone. */
export const AuthorityNav = ({ needsActionCount = 0, isBottomBar = false }) => (
  <nav
    aria-label="Main"
    className={
      isBottomBar
        ? 'safe-area-pb grid shrink-0 grid-cols-5 border-t border-salvus-border bg-salvus-surface md:hidden'
        : 'hidden h-full items-stretch gap-1 md:flex'
    }
  >
    {PLACES.map(({ to, label, Icon, end }) => (
      <NavLink
        key={to}
        to={to}
        end={end}
        className={({ isActive }) =>
          cn(
            'relative flex items-center font-medium transition-colors',
            isBottomBar
              ? 'min-h-14 flex-col justify-center gap-0.5 text-xs'
              : 'gap-2 px-2.5 text-sm lg:px-3.5',
            isActive
              ? 'text-salvus-accent-text'
              : 'text-salvus-text-secondary hover:text-salvus-text-primary'
          )
        }
      >
        {({ isActive }) => (
          <>
            <Icon
              className={isBottomBar ? 'h-5 w-5' : 'hidden h-4 w-4 lg:block'}
              aria-hidden="true"
            />
            <span>{label}</span>
            {end && needsActionCount > 0 && (
              <span
                className={cn(
                  'grid h-5 min-w-5 place-items-center rounded-full bg-salvus-critical px-1 text-xs font-semibold tabular-nums text-salvus-on-accent',
                  isBottomBar && 'absolute left-1/2 top-1 ml-1.5'
                )}
              >
                {needsActionCount}
                <span className="sr-only"> need action</span>
              </span>
            )}
            {isActive && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute inset-x-2 h-0.5 bg-salvus-accent',
                  isBottomBar ? 'top-0' : 'bottom-0'
                )}
              />
            )}
          </>
        )}
      </NavLink>
    ))}
  </nav>
)

export default AuthorityNav
