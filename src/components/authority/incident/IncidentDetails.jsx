import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, MapPin, Phone, Siren, X } from 'lucide-react'
import {
  formatAge,
  getNextStep,
  getSeverityBadge,
  getStatusBadge,
  getTypeLabel,
} from '../../../features/authority/incidents/incidentUtils'
import { cn } from '../../../lib/utils'
import { Badge, Button, Modal } from '../../ui'
import { EvidenceLightboxModal } from '../EvidenceLightboxModal'
import { MoreDetails } from './MoreDetails'
import { ReviewStep } from './ReviewStep'
import { TrackStep } from './TrackStep'
import { UnitPicker } from './UnitPicker'

const STEPS = [
  { id: 'review', label: 'Review', title: 'Check the report' },
  { id: 'send', label: 'Send', title: 'Choose a unit' },
  { id: 'track', label: 'Track', title: 'Follow the unit' },
  { id: 'resolve', label: 'Resolve', title: 'Close the incident' },
]

const Progress = ({ step }) => {
  const current = STEPS.findIndex(({ id }) => id === step)
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label="Progress">
      {STEPS.map(({ id, label }, index) => {
        const isDone = index < current
        const isCurrent = index === current
        return (
          <li key={id} aria-current={isCurrent ? 'step' : undefined}>
            <span
              aria-hidden="true"
              className={cn(
                'block h-1 rounded-full',
                index <= current ? 'bg-salvus-accent' : 'bg-salvus-border'
              )}
            />
            <span
              className={cn(
                'mt-1.5 flex items-center gap-1 text-sm',
                isCurrent ? 'font-semibold' : 'text-salvus-text-secondary'
              )}
            >
              {isDone && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              {label}
              {isDone && <span className="sr-only"> done</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

const Photos = ({ incident }) => {
  const [openIndex, setOpenIndex] = useState(null)
  if (!incident.attachments.length) return null
  return (
    <div>
      <p className="text-sm text-salvus-text-secondary">Photos from the citizen, not checked</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {incident.attachments.map((photo, index) => (
          <li key={photo.id}>
            <button
              type="button"
              onClick={() => setOpenIndex(index)}
              aria-label={`Open photo ${index + 1}`}
              className="block cursor-pointer overflow-hidden rounded-lg border border-salvus-border"
            >
              <img
                src={photo.thumbnail_url || photo.url}
                alt=""
                loading="lazy"
                className="h-20 w-20 object-cover"
              />
            </button>
          </li>
        ))}
      </ul>
      <EvidenceLightboxModal
        isOpen={openIndex !== null}
        onClose={() => setOpenIndex(null)}
        incident={incident}
        attachments={incident.attachments}
        initialIndex={openIndex ?? 0}
      />
    </div>
  )
}

const Fact = ({ label, children }) => (
  <>
    <dt className="text-salvus-text-secondary">{label}</dt>
    <dd className="min-w-0">{children}</dd>
  </>
)

/** Closing an incident without the normal steps. Always asks first. */
const OtherActions = ({ incident, desk }) => {
  const [asking, setAsking] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const actions = [
    incident.status === 'VERIFIED' && {
      status: 'RESOLVED',
      label: 'Resolve without a unit',
      question: 'Resolve without sending a unit?',
      text: 'Use this when help is no longer needed. The citizen will see that it is resolved.',
      variant: 'primary',
      done: `${incident.ticket_id} is resolved`,
    },
    {
      status: 'CANCELLED',
      label: 'Cancel incident',
      question: 'Cancel this incident?',
      text: desk.assignedUnit
        ? `${desk.assignedUnit.unit_name} will be called back. This cannot be undone.`
        : 'Use this for false or double reports. This cannot be undone.',
      variant: 'danger',
      done: `${incident.ticket_id} is cancelled`,
    },
  ].filter(Boolean)

  const confirm = async () => {
    setIsSaving(true)
    await desk.setStatus(asking.status, asking.done)
    setIsSaving(false)
    setAsking(null)
  }

  return (
    <div className="-mx-2 flex flex-wrap border-t border-salvus-border pt-2">
      {actions.map((action) => (
        <Button key={action.status} variant="quiet" onClick={() => setAsking(action)}>
          {action.label}
        </Button>
      ))}
      <Modal
        isOpen={asking !== null}
        onClose={() => setAsking(null)}
        title={asking?.question}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAsking(null)}>
              Go back
            </Button>
            <Button variant={asking?.variant} loading={isSaving} onClick={confirm}>
              {asking?.label}
            </Button>
          </>
        }
      >
        <p className="text-sm">{asking?.text}</p>
      </Modal>
    </div>
  )
}

/** One incident: what happened, where, who is affected, and the one next step. */
export const IncidentDetails = ({
  incident,
  place,
  desk,
  shelters = [],
  now,
  canSimulate = false,
  isFullPanel = false,
  onClose,
  onShowMap = null,
}) => {
  const headingRef = useRef(null)
  const [showMore, setShowMore] = useState(false)
  const step = getNextStep(incident.status)
  const isOpen = step !== 'closed'
  const severity = getSeverityBadge(incident.severity)
  const status = getStatusBadge(incident.status)
  const units = desk.dispatch.candidateList

  // Where the details take the place of the list, move the keyboard there too
  useEffect(() => {
    if (isFullPanel) headingRef.current?.focus()
  }, [isFullPanel])

  return (
    <article aria-labelledby="incident-title" className="pb-8">
      <header className="sticky top-0 z-10 flex items-center gap-1 border-b border-salvus-border bg-salvus-surface py-1 pl-2 pr-2">
        {isFullPanel && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to all incidents"
            className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-lg text-salvus-text-secondary hover:bg-salvus-surface-hover"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
        <h2
          ref={headingRef}
          id="incident-title"
          tabIndex={-1}
          className={cn(
            'min-w-0 flex-1 truncate font-semibold outline-none',
            !isFullPanel && 'pl-2'
          )}
        >
          {getTypeLabel(incident.type)}
          <span className="ml-2 text-sm font-normal text-salvus-text-secondary">
            {incident.ticket_id}
          </span>
        </h2>
        {onShowMap && (
          <Button variant="quiet" onClick={onShowMap}>
            Map
          </Button>
        )}
        {!isFullPanel && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-lg text-salvus-text-secondary hover:bg-salvus-surface-hover"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </header>

      <div className="space-y-5 px-4 pt-4">
        <div className="flex flex-wrap gap-1.5">
          {incident.is_sos && (
            <Badge variant="critical" icon={<Siren className="h-4 w-4" />}>
              SOS
            </Badge>
          )}
          <Badge variant={severity.variant}>{severity.label}</Badge>
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>

        <p className="text-base leading-relaxed">{incident.description}</p>

        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <Fact label="Where">
            <span className="flex items-start gap-1.5 font-medium">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {place || incident.location_name || 'Not known'}
            </span>
          </Fact>
          <Fact label="People">
            {incident.affected_count != null
              ? `${incident.affected_count} affected`
              : 'Number not reported'}
          </Fact>
          <Fact label="Reported">
            {incident.created_at ? (
              <time dateTime={incident.created_at}>
                {formatAge(incident.created_at, now).replace(/(min|h|days)$/, '$1 ago')}
              </time>
            ) : (
              'Time not known'
            )}
            {incident.reporter_name && ` by ${incident.reporter_name}`}
          </Fact>
          {incident.reporter_phone && (
            <Fact label="Phone">
              <a
                href={`tel:${incident.reporter_phone.replace(/[^+\d]/g, '')}`}
                className="-my-2 inline-flex min-h-9 items-center gap-1.5 font-medium text-salvus-accent-text underline underline-offset-2"
              >
                <Phone className="h-4 w-4" aria-hidden="true" />
                {incident.reporter_phone}
              </a>
            </Fact>
          )}
        </dl>

        <Photos incident={incident} />

        {isOpen ? (
          <section
            aria-labelledby="next-step"
            className="space-y-4 rounded-xl border border-salvus-border bg-salvus-surface-elevated p-4"
          >
            <Progress step={step} />
            <h3 id="next-step" className="text-base font-semibold">
              {STEPS.find(({ id }) => id === step).title}
            </h3>
            {step === 'review' && <ReviewStep incident={incident} triage={desk.triage} />}
            {step === 'send' && (
              <UnitPicker
                units={units}
                isLoading={desk.dispatch.isLoadingCandidates}
                error={desk.dispatch.candidatesError}
                onChoose={desk.requestUnit}
                onPreview={desk.dispatch.previewUnit}
                onRetry={desk.dispatch.refreshCandidates}
              />
            )}
            {(step === 'track' || step === 'resolve') && (
              <TrackStep incident={incident} desk={desk} canSimulate={canSimulate} />
            )}
          </section>
        ) : (
          <p className="rounded-xl bg-salvus-muted p-4 text-sm">
            This incident is closed. Nothing more to do.
          </p>
        )}

        <div>
          <button
            type="button"
            aria-expanded={showMore}
            onClick={() => setShowMore((open) => !open)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between border-t border-salvus-border text-left text-sm font-medium"
          >
            {showMore ? 'Hide details' : 'Show details'}
            <ChevronDown
              className={cn('h-4 w-4 transition-transform', showMore && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
          {showMore && (
            <MoreDetails
              incident={incident}
              triage={desk.triage}
              topUnit={step === 'send' ? units[0] : null}
              shelters={shelters}
              isOpen={isOpen}
            />
          )}
          {isOpen && <OtherActions incident={incident} desk={desk} />}
        </div>
      </div>
    </article>
  )
}

export default IncidentDetails
