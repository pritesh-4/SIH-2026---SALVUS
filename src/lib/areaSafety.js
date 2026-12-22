/**
 * What the citizen may be told about their area.
 *
 * Only a completed check may say that no hazards are known. No location, or a feed that did
 * not answer, must read as "not checked", never as "clear".
 */

/** True only when a feed answered. The API wrappers resolve with success: false on failure. */
export const feedAnswered = (settled) =>
  settled?.status === 'fulfilled' && settled.value?.success === true

/** Copy for the advisory card when there is no advisory to show. */
export const describeNoAdvisory = (level) => {
  if (level === 'SAFE') {
    return {
      variant: 'safe',
      badgeText: 'No known hazards',
      headline: 'No hazard warnings near you',
      description: 'The weather and disaster feeds we watch report nothing active in your area.',
      source: 'Live weather and disaster feeds',
    }
  }
  if (level === 'LOCATION_REQUIRED') {
    return {
      variant: 'neutral',
      badgeText: 'Not checked',
      headline: "We can't check your area yet",
      description:
        'Turn on location or choose a landmark to see hazards near you. Warnings for other areas are in Alerts.',
      source: 'Needs your location',
    }
  }
  return {
    variant: 'neutral',
    badgeText: 'Not confirmed',
    headline: "We can't confirm conditions right now",
    description:
      'We are still waiting for the hazard feeds. Follow local instructions. You can still send an SOS.',
    source: 'Hazard feeds not confirmed',
  }
}
