/**
 * What the citizen may be told about their area.
 *
 * Only a completed check may say that no hazards are known. No location, or a feed that did
 * not answer, must read as "not checked", never as "clear".
 */

/** True only when a feed answered. The API wrappers resolve with success: false on failure. */
export const feedAnswered = (settled) =>
  settled?.status === 'fulfilled' && settled.value?.success === true

const KNOWN_LEVELS = {
  CRITICAL: { tone: 'critical', lead: 'Danger near you' },
  WARNING: { tone: 'warning', lead: 'Warning near you' },
  WATCH: { tone: 'neutral', lead: 'Be aware' },
}

/** The risk in one sentence: { tone, sentence, detail }. */
export const describeArea = (level, advisory = null) => {
  // A listed hazard always wins over a "safe" level
  const known = KNOWN_LEVELS[level] || (level === 'SAFE' && advisory && KNOWN_LEVELS.WATCH)
  if (known) {
    return {
      tone: known.tone,
      sentence: advisory?.title ? `${known.lead}: ${advisory.title}` : `${known.lead}.`,
      detail: advisory?.recommended_action || 'Open Alerts to see what to do.',
    }
  }
  if (level === 'SAFE') {
    return {
      tone: 'safe',
      sentence: 'No known hazards near you.',
      detail: 'The weather and disaster services we check report nothing here.',
    }
  }
  if (level === 'LOCATION_REQUIRED') {
    return {
      tone: 'neutral',
      sentence: 'We don’t know where you are yet.',
      detail: 'Share your location to see hazards and shelters near you.',
    }
  }
  return {
    tone: 'neutral',
    sentence: 'We can’t check your area right now.',
    detail: 'The hazard services did not answer. Follow local instructions. SOS still works.',
  }
}
