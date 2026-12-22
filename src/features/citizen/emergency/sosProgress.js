import { deriveTimelineSteps, getStatusRank } from '../../../lib/stateMachine.js'

const STEPS = [
  { id: 'SOS_ACTIVE', label: 'SOS received', description: '' },
  { id: 'VERIFIED', label: 'Checked by a coordinator', description: '' },
  { id: 'ASSIGNED', label: 'Rescue team sent', description: '' },
  { id: 'ON_SCENE', label: 'Team is with you', description: '' },
]

/**
 * The steps a citizen cares about: { id, label, isDone, time }. A step counts only while the SOS
 * is at or past it: when a unit is called away, "Rescue team sent" is open again.
 */
export const sosSteps = (state, incident) =>
  deriveTimelineSteps(state, incident?.events, incident?.created_at, STEPS).map((step) => {
    const isDone = getStatusRank(step.id) <= getStatusRank(state)
    const label =
      step.id === 'SOS_ACTIVE' && nounOf(incident) === 'report' ? 'Report received' : step.label
    return { id: step.id, label, isDone, time: isDone ? step.formattedTime : null }
  })

/** "SOS", or "report" for a problem that the citizen reported without danger to life. */
export const nounOf = (incident) => (incident?.is_sos === false ? 'report' : 'SOS')

/** What is happening and what comes next. `unit` is the real unit name, or null. */
export const sosMessage = (state, unit = null, noun = 'SOS') => {
  const team = unit || 'A rescue team'
  switch (state) {
    case 'VERIFIED':
      return {
        title: `A coordinator confirmed your ${noun}`,
        text: 'They are choosing the best rescue team for you.',
      }
    case 'ASSIGNED':
      return { title: `${team} is getting ready`, text: 'They will leave for your place soon.' }
    case 'EN_ROUTE':
      return { title: `${team} is coming to you`, text: 'Stay where you are if it is safe.' }
    case 'NEARBY':
      return {
        title: `${team} is close`,
        text: 'Show where you are: shout, use a light or wave a bright cloth.',
      }
    case 'ON_SCENE':
      return { title: `${team} has arrived`, text: 'Do what the team tells you.' }
    default:
      return {
        title: `Your ${noun} was received`,
        text:
          noun === 'SOS'
            ? 'A coordinator is reading it now. The next step is to send a team.'
            : 'A coordinator is reading it now.',
      }
  }
}

const ADVICE = {
  flood: ['Go to the highest dry floor.', 'Stay out of moving water and away from wires.'],
  fire: ['Get out and stay out.', 'In smoke, stay low and close doors behind you.'],
  medical: ['Stay with the injured person.', 'Press hard on heavy bleeding with a clean cloth.'],
  structural: ['Do not move heavy pieces.', 'Tap on a pipe or wall so people can find you.'],
}

export const sosAdvice = (type) => [
  ...(ADVICE[type] || ['Move away from the danger if you can do it safely.']),
  'Keep your phone on and save its battery.',
]
