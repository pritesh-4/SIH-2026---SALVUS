import { Link } from 'react-router-dom'
import { cn } from '../../lib/utils'

const VARIANTS = {
  secondary:
    'border border-salvus-border bg-salvus-surface text-salvus-text-primary hover:border-salvus-border-strong hover:bg-salvus-surface-hover',
  primary: 'bg-salvus-accent text-salvus-on-accent hover:bg-salvus-accent-hover',
}

/** A link that looks like a Button: `to` for a page of the app, `href` for a phone number or site. */
export const LinkButton = ({ to, href, variant = 'secondary', Icon, className, children }) => {
  const props = {
    className: cn(
      'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors duration-150',
      VARIANTS[variant],
      className
    ),
    children: (
      <>
        {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
        {children}
      </>
    ),
  }
  if (to) return <Link to={to} {...props} />
  const isWeb = href.startsWith('http')
  return <a href={href} {...(isWeb && { target: '_blank', rel: 'noreferrer' })} {...props} />
}

export default LinkButton
