import { NavLink } from 'react-router-dom'
import { cn } from '../../lib/utils'

/**
 * The places of a portal: in the top bar, or along the bottom on a phone.
 * A place is { to, label, Icon, end, count, countLabel }.
 */
export const PortalNav = ({ places, isBottomBar = false }) => (
  <nav
    aria-label="Main"
    className={
      isBottomBar
        ? 'safe-area-pb grid shrink-0 auto-cols-fr grid-flow-col border-t border-salvus-border bg-salvus-surface md:hidden'
        : 'hidden h-full items-stretch gap-1 md:flex'
    }
  >
    {places.map(({ to, label, Icon, end, count = 0, countLabel }) => (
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
            {count > 0 && (
              <span
                className={cn(
                  'grid h-5 min-w-5 place-items-center rounded-full bg-salvus-critical px-1 text-xs font-semibold tabular-nums text-salvus-on-accent',
                  isBottomBar && 'absolute left-1/2 top-1 ml-1.5'
                )}
              >
                {count > 99 ? '99+' : count}
                <span className="sr-only"> {countLabel}</span>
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

export default PortalNav
