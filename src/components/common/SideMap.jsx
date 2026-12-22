import { useMediaQuery } from '../../hooks/useMediaQuery'
import { cn } from '../../lib/utils'
import { SalvusLeafletMap } from './SalvusLeafletMap'

/** A map beside the content of a wide screen. On a phone it is not loaded: it would cost data. */
export const SideMap = ({ from = '64rem', className, ...map }) => {
  const hasRoom = useMediaQuery(`(min-width: ${from})`)
  if (!hasRoom) return null
  return (
    <div
      className={cn('isolate overflow-hidden rounded-xl border border-salvus-border', className)}
    >
      <SalvusLeafletMap showRecenterBtn={false} {...map} />
    </div>
  )
}

/** A page's list on the left and, from 1280 px, its map on the right. The map stays in view. */
export const WithSideMap = ({ children, ...map }) => (
  <div className="xl:grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start xl:gap-6">
    <div className="min-w-0">{children}</div>
    <SideMap from="80rem" className="sticky top-6 h-[calc(100dvh-12.5rem)] min-h-96" {...map} />
  </div>
)

export default SideMap
