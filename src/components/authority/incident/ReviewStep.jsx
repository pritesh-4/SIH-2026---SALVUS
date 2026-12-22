import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import {
  CAPABILITY_OPTIONS,
  SEVERITY_OPTIONS,
  TYPE_OPTIONS,
  getCapabilityLabel,
  getSeverityBadge,
  getTriageDifferences,
  getTypeLabel,
} from '../../../features/authority/incidents/incidentUtils'
import { Button, FormField, Select, Textarea } from '../../ui'

const Choice = ({ id, label, options, value, onChange }) => (
  <FormField label={label} htmlFor={id}>
    <Select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  </FormField>
)

/** Step 1: a person confirms or corrects the report. Nothing can be sent before this. */
export const ReviewStep = ({ incident, triage }) => {
  const suggestion = incident.ai_triage
  const differences = getTriageDifferences(incident)
  const [form, setForm] = useState(null)
  const set = (field) => (value) => setForm((current) => ({ ...current, [field]: value }))

  const openForm = () =>
    setForm({
      adjusted_type: suggestion?.incident_type || incident.type,
      adjusted_severity: suggestion?.severity || incident.severity,
      adjusted_capability: suggestion?.recommended_capability || CAPABILITY_OPTIONS[0].value,
      reviewer_notes: '',
    })

  if (form) {
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          triage.adjustTriage(incident, {
            ...form,
            reviewer_notes: form.reviewer_notes.trim() || null,
          })
        }}
      >
        <Choice
          id="review-type"
          label="Type of emergency"
          options={TYPE_OPTIONS}
          value={form.adjusted_type}
          onChange={set('adjusted_type')}
        />
        <Choice
          id="review-severity"
          label="Severity"
          options={SEVERITY_OPTIONS}
          value={form.adjusted_severity}
          onChange={set('adjusted_severity')}
        />
        <Choice
          id="review-capability"
          label="Unit needed"
          options={CAPABILITY_OPTIONS}
          value={form.adjusted_capability}
          onChange={set('adjusted_capability')}
        />
        <FormField label="Note for the record (optional)" htmlFor="review-note">
          <Textarea
            id="review-note"
            rows={2}
            maxLength={1000}
            value={form.reviewer_notes}
            onChange={(event) => set('reviewer_notes')(event.target.value)}
          />
        </FormField>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" fullWidth loading={triage.isVerifyingTriage}>
            Save and verify
          </Button>
          <Button variant="secondary" onClick={() => setForm(null)}>
            Back
          </Button>
        </div>
      </form>
    )
  }

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-salvus-text-secondary">Reported as</dt>
        <dd className="font-medium">{getTypeLabel(incident.type)}</dd>
        <dt className="text-salvus-text-secondary">Severity</dt>
        <dd className="font-medium">{getSeverityBadge(incident.severity).label}</dd>
        {suggestion?.recommended_capability && (
          <>
            <dt className="text-salvus-text-secondary">Unit needed</dt>
            <dd className="font-medium">
              {getCapabilityLabel(suggestion.recommended_capability)}{' '}
              <span className="font-normal text-salvus-text-secondary">(AI suggestion)</span>
            </dd>
          </>
        )}
      </dl>

      {differences.length > 0 && (
        <p className="flex gap-2 rounded-lg bg-salvus-warning-bg p-3 text-sm text-salvus-warning-text">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            The AI suggests {differences.join(', and ')}. Choose “Change first” to use that.
          </span>
        </p>
      )}
      {!suggestion && (
        <p className="text-sm text-salvus-text-secondary">
          The AI suggestion is not ready. You can verify without it.
        </p>
      )}

      <div className="flex gap-2">
        <Button
          variant="primary"
          fullWidth
          loading={triage.isVerifyingTriage}
          onClick={() => triage.verifyTriage(incident)}
        >
          Verify report
        </Button>
        <Button variant="secondary" className="shrink-0" onClick={openForm}>
          Change first
        </Button>
      </div>
    </div>
  )
}

export default ReviewStep
