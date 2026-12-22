import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { PortalPage } from '../components/common/PortalPage'
import { WithSideMap } from '../components/common/SideMap'
import { Badge, Button, Card, EmptyState, LoadingState } from '../components/ui'
import { groupHazards } from '../features/authority/intelligence/hazardGroups'

const SEVERITY = {
  CRITICAL: { label: 'Critical', variant: 'critical' },
  WARNING: { label: 'Warning', variant: 'warning' },
}

const SHORT_LIST = 5

const Section = ({ title, count = null, children }) => (
  <section className="mt-8">
    <h2 className="text-h3 mb-3 font-semibold">
      {title}
      {count != null && (
        <span className="ml-2 font-normal tabular-nums text-salvus-text-secondary">{count}</span>
      )}
    </h2>
    {children}
  </section>
)

const until = (time) =>
  time && !isNaN(new Date(time))
    ? `Until ${new Date(time).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
    : null

const Warnings = ({ hazards, limit }) => {
  const [showsAll, setShowsAll] = useState(false)
  return (
    <Card padding="none">
      <ul className="divide-y divide-salvus-border">
        {(showsAll ? hazards : hazards.slice(0, limit)).map((hazard) => {
          const severity = SEVERITY[hazard.severity] || { label: 'Watch', variant: 'neutral' }
          return (
            <li key={hazard.id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-semibold">{hazard.title}</h3>
                <Badge variant={severity.variant}>{severity.label}</Badge>
              </div>
              <p className="mt-1 max-w-prose text-sm text-salvus-text-secondary">
                {hazard.description}
              </p>
              <p className="mt-1 text-sm text-salvus-text-muted">
                {[hazard.source && `Source: ${hazard.source}`, until(hazard.expires_at)]
                  .filter(Boolean)
                  .join('. ')}
              </p>
            </li>
          )
        })}
      </ul>
      {hazards.length > limit && (
        <div className="border-t border-salvus-border p-2">
          <Button
            variant="quiet"
            fullWidth
            aria-expanded={showsAll}
            onClick={() => setShowsAll(!showsAll)}
          >
            {showsAll ? 'Show fewer' : `Show all ${hazards.length}`}
          </Button>
        </div>
      )}
    </Card>
  )
}

export const AuthorityHazards = () => {
  const { situation, fleet, shelters } = useOutletContext()
  const { situationSummary: summary, liveHazards: hazards, incidentClusters: groups } = situation
  const [showsElsewhere, setShowsElsewhere] = useState(false)
  const { near, elsewhere } = groupHazards(hazards, [
    ...fleet.liveResponders,
    ...shelters.liveShelters,
  ])
  const isLoading = situation.isRefreshingSituation && !summary && !hazards.length

  return (
    <PortalPage
      title="Hazards"
      description="Weather and disaster warnings, and places with many reports."
      action={
        <Button
          variant="secondary"
          loading={situation.isRefreshingSituation}
          onClick={situation.loadSituationIntelligence}
        >
          Refresh
        </Button>
      }
    >
      {isLoading ? (
        <LoadingState variant="skeleton" lines={8} label="Loading hazards" />
      ) : (
        <WithSideMap
          label="Map of the warnings, your units and your shelters"
          center={null}
          hazards={hazards}
          responders={fleet.responderMapPoints}
          shelters={shelters.shelterMapPoints}
          clusters={groups}
          fitPoints={[...fleet.responderMapPoints, ...shelters.shelterMapPoints].map(
            ({ lat, lng }) => [lat, lng]
          )}
        >
          <Card>
            <h2 className="text-h3 font-semibold">Situation now</h2>
            <p className="mt-2 max-w-prose text-base leading-relaxed">
              {summary?.briefing || 'No summary is available. Use Refresh to try again.'}
            </p>
            {summary?.key_priorities?.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-salvus-text-secondary">
                {summary.key_priorities.map((priority) => (
                  <li key={priority}>{priority}</li>
                ))}
              </ul>
            )}
            {summary?.provider?.startsWith('gemini') && (
              <p className="mt-3 text-sm text-salvus-text-muted">
                AI wrote the first paragraph from the live numbers. Check it before you act on it.
              </p>
            )}
          </Card>

          <Section title="Warnings near your units and shelters" count={near.length}>
            {near.length ? (
              <Warnings hazards={near} limit={SHORT_LIST} />
            ) : (
              <EmptyState
                title={hazards.length ? 'No warnings nearby' : 'No warnings listed'}
                description="Warnings within 100 km, or that reach you from further away, appear here."
              />
            )}
          </Section>

          {elsewhere.length > 0 && (
            <Section title="Warnings elsewhere" count={elsewhere.length}>
              {showsElsewhere ? (
                <Warnings hazards={elsewhere} limit={elsewhere.length} />
              ) : (
                <Button variant="secondary" onClick={() => setShowsElsewhere(true)}>
                  Show warnings elsewhere
                </Button>
              )}
            </Section>
          )}

          <Section title="Places with many reports" count={groups.length}>
            {groups.length ? (
              <Card padding="none">
                <ul className="divide-y divide-salvus-border">
                  {groups.map((group) => (
                    <li
                      key={group.cluster_id}
                      className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2 text-sm"
                    >
                      <span className="font-medium">{group.cluster_name}</span>
                      <span className="flex items-center gap-4 tabular-nums text-salvus-text-secondary">
                        {group.incident_count} reports, {group.critical_count} critical
                        <Link
                          to={`/authority?incident=${group.incident_ids[0]}`}
                          className="inline-flex min-h-11 items-center font-medium text-salvus-info-text underline underline-offset-2"
                        >
                          Open the first
                        </Link>
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : (
              <EmptyState title="No reports close together" />
            )}
          </Section>
        </WithSideMap>
      )}
    </PortalPage>
  )
}

export default AuthorityHazards
