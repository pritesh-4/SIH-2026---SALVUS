import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { AuthorityPage } from '../components/authority/AuthorityPage'
import { Badge, Button, Card, EmptyState, LoadingState } from '../components/ui'

const SEVERITY = {
  CRITICAL: { label: 'Critical', variant: 'critical' },
  WARNING: { label: 'Warning', variant: 'warning' },
}

// The most serious first, the rest behind one button
const SHORT_LIST = 5
const RANK = { CRITICAL: 0, WARNING: 1 }
const rankOf = (hazard) => RANK[hazard.severity] ?? 2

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

export const AuthorityHazards = () => {
  const { situation } = useOutletContext()
  const { situationSummary: summary, liveHazards: hazards, incidentClusters: groups } = situation
  const [showsAll, setShowsAll] = useState(false)
  const sorted = [...hazards].sort((a, b) => rankOf(a) - rankOf(b))
  const isLoading = situation.isRefreshingSituation && !summary && !hazards.length

  return (
    <AuthorityPage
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
        <>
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
          </Card>

          <Section title="Warnings" count={hazards.length}>
            {hazards.length ? (
              <Card padding="none">
                <ul className="divide-y divide-salvus-border">
                  {(showsAll ? sorted : sorted.slice(0, SHORT_LIST)).map((hazard) => {
                    const severity = SEVERITY[hazard.severity] || {
                      label: 'Watch',
                      variant: 'neutral',
                    }
                    return (
                      <li key={hazard.id} className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-semibold">{hazard.title}</h3>
                          <Badge variant={severity.variant}>{severity.label}</Badge>
                        </div>
                        <p className="mt-1 max-w-prose text-sm text-salvus-text-secondary">
                          {hazard.description}
                        </p>
                        {hazard.source && (
                          <p className="mt-1 text-sm text-salvus-text-muted">
                            Source: {hazard.source}
                          </p>
                        )}
                      </li>
                    )
                  })}
                </ul>
                {hazards.length > SHORT_LIST && (
                  <div className="border-t border-salvus-border p-2">
                    <Button
                      variant="ghost"
                      fullWidth
                      aria-expanded={showsAll}
                      onClick={() => setShowsAll(!showsAll)}
                    >
                      {showsAll ? 'Show fewer' : `Show all ${hazards.length}`}
                    </Button>
                  </div>
                )}
              </Card>
            ) : (
              <EmptyState title="No warnings listed" />
            )}
          </Section>

          <Section title="Places with many reports" count={groups.length}>
            {groups.length ? (
              <Card padding="none">
                <ul className="divide-y divide-salvus-border">
                  {groups.map((group) => (
                    <li key={group.cluster_id} className="flex justify-between gap-4 p-4 text-sm">
                      <span className="font-medium">{group.cluster_name}</span>
                      <span className="shrink-0 tabular-nums text-salvus-text-secondary">
                        {group.incident_count} reports, {group.critical_count} critical
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : (
              <EmptyState title="No reports close together" />
            )}
          </Section>
        </>
      )}
    </AuthorityPage>
  )
}

export default AuthorityHazards
