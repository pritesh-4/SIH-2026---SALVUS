/** How far a position can be trusted, in words: precise, approximate, rough or not known. */
export const accuracyWords = (location) => {
  if (location.source === 'LANDMARK') return 'A place you chose, not GPS'
  const within = location.accuracy != null ? `, within ${Math.round(location.accuracy)} m` : ''
  switch (location.accuracyTier) {
    case 'HIGH':
    case 'GOOD':
      return `Precise${within}`
    case 'APPROXIMATE':
      return `Approximate${within}`
    case 'LOW':
      return `Rough${within}`
    default:
      return 'Accuracy not known'
  }
}
