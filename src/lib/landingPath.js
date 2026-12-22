/** Where to go after signing in: the page they were on the way to, if it is on their side. */
export const landingPath = (role, cameFrom) => {
  const home = role === 'AUTHORITY' ? '/authority' : '/citizen'
  return cameFrom?.pathname?.startsWith(home) ? cameFrom.pathname + (cameFrom.search || '') : home
}
