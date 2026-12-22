import {
  describeEvent,
  formatKm,
  getCapabilityLabel,
} from '../../../features/authority/incidents/incidentUtils'
import { Button } from '../../ui'

const SCORE_PARTS = [
  ['capability', 'Right equipment'],
  ['availability', 'Free now'],
  ['distance', 'Distance'],
  ['eta', 'Arrival time'],
  ['workload', 'Workload'],
  ['severity_fit', 'Fits the severity'],
]

const Section = ({ title, children }) => (
  <section className="space-y-2 border-t border-salvus-border py-4 text-sm first:border-t-0">
    <h3 className="font-semibold">{title}</h3>
    {children}
  </section>
)

const Notes = ({ items }) => (
  <ul className="list-disc space-y-1 pl-5 text-salvus-text-secondary">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
)

const AiSection = ({ incident, triage, isOpen }) => {
  const suggestion = incident.ai_triage
  const signals = suggestion?.key_signals?.length
    ? suggestion.key_signals
    : suggestion?.reported_conditions || []
  return (
    <Section title="AI suggestion">
      {suggestion ? (
        <>
          <p className="text-salvus-text-secondary">
            {suggestion.priority_reasoning || suggestion.priorityReasoning}
          </p>
          {signals.length > 0 && <Notes items={signals} />}
          {suggestion.uncertainty_flags?.length > 0 && (
            <>
              <p className="font-medium">Not certain</p>
              <Notes items={suggestion.uncertainty_flags} />
            </>
          )}
          {suggestion.image_assessment_hint && (
            <p className="text-salvus-text-secondary">
              From the photo, not checked: {suggestion.image_assessment_hint}
            </p>
          )}
          <p className="text-salvus-text-secondary">
            {suggestion.recommended_capability &&
              `Suggested unit: ${getCapabilityLabel(suggestion.recommended_capability)}. `}
            {typeof suggestion.confidence === 'number' &&
              `Confidence: ${Math.round(suggestion.confidence * 100)}%. `}
            {suggestion.source_label === 'RULE-BASED TRIAGE' && 'Made by fixed rules, not an AI.'}
          </p>
        </>
      ) : (
        <p className="text-salvus-text-secondary">No suggestion yet.</p>
      )}
      {isOpen && (
        <Button
          variant="secondary"
          size="sm"
          loading={triage.isAnalyzingTriage}
          onClick={() => triage.reevaluateTriage(incident)}
        >
          Ask the AI again
        </Button>
      )}
    </Section>
  )
}

const ScoreSection = ({ unit }) => {
  const breakdown = unit?.explanation?.breakdown
  if (!breakdown) return null
  return (
    <Section title={`Why ${unit.unit_name} is ranked first`}>
      <table className="w-full tabular-nums">
        <thead className="sr-only">
          <tr>
            <th>Reason</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {SCORE_PARTS.map(([key, label]) => (
            <tr key={key}>
              <th scope="row" className="py-0.5 text-left font-normal text-salvus-text-secondary">
                {label}
              </th>
              <td className="py-0.5 text-right">
                {breakdown[`${key}_score`]} of {breakdown.max_weights?.[key]}
              </td>
            </tr>
          ))}
          <tr className="border-t border-salvus-border font-semibold">
            <th scope="row" className="py-1 text-left">
              Total
            </th>
            <td className="py-1 text-right">{breakdown.final_score} of 100</td>
          </tr>
        </tbody>
      </table>
      <p className="text-salvus-text-secondary">A fixed formula ranks the units, not the AI.</p>
    </Section>
  )
}

/** Everything that explains the incident but is not needed to act on it. */
export const MoreDetails = ({ incident, triage, topUnit, shelters, isOpen }) => {
  const history = [...incident.events].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  )
  return (
    <div>
      <AiSection incident={incident} triage={triage} isOpen={isOpen} />
      <ScoreSection unit={topUnit} />
      {shelters.length > 0 && (
        <Section title="Nearest shelters">
          <ul className="space-y-1.5">
            {shelters.slice(0, 3).map((shelter) => (
              <li key={shelter.id} className="flex justify-between gap-3">
                <span className="min-w-0">{shelter.name}</span>
                <span className="shrink-0 tabular-nums text-salvus-text-secondary">
                  {shelter.distanceKm != null && `${formatKm(shelter.distanceKm)}, `}
                  {shelter.available_beds ?? 0} beds free
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="History">
        {history.length ? (
          <ol className="space-y-1.5">
            {history.map((event) => (
              <li key={event.id} className="flex justify-between gap-3">
                <span>
                  {describeEvent(event)}
                  {event.actor && (
                    <span className="text-salvus-text-secondary"> by {event.actor}</span>
                  )}
                </span>
                <time
                  dateTime={event.created_at}
                  className="shrink-0 tabular-nums text-salvus-text-secondary"
                >
                  {new Date(event.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-salvus-text-secondary">No changes yet.</p>
        )}
      </Section>
      {incident.latitude != null && incident.longitude != null && (
        <Section title="Coordinates">
          <p className="tabular-nums text-salvus-text-secondary">
            {incident.latitude.toFixed(5)}, {incident.longitude.toFixed(5)}
          </p>
        </Section>
      )}
    </div>
  )
}

export default MoreDetails
