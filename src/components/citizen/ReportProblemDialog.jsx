import { useRef, useState } from 'react'
import {
  Building2,
  Camera,
  CircleCheck,
  CircleEllipsis,
  Construction,
  Flame,
  LocateFixed,
  Waves,
  Zap,
} from 'lucide-react'
import { useAreaName } from '../../features/citizen/useAreaName'
import { useReportProblem } from '../../features/citizen/report/useReportProblem'
import { useLocation } from '../../hooks/useLocation'
import { formatCoordinates } from '../../lib/location'
import { cn } from '../../lib/utils'
import { Alert, Button, FormField, Input, Modal, Select, Textarea } from '../ui'
import { PointPicker } from './PointPicker'

const TYPES = [
  { value: 'flood', label: 'Flood water', Icon: Waves },
  { value: 'hazard', label: 'Blocked road', Icon: Construction },
  { value: 'power_line', label: 'Fallen power line', Icon: Zap },
  { value: 'structural', label: 'Damaged building', Icon: Building2 },
  { value: 'fire', label: 'Fire or smoke', Icon: Flame },
  { value: 'other', label: 'Something else', Icon: CircleEllipsis },
]

const SEVERITIES = [
  { value: 'LOW', label: 'Minor, no danger right now' },
  { value: 'MEDIUM', label: 'Needs attention soon' },
  { value: 'HIGH', label: 'Dangerous for people nearby' },
]

const FieldError = ({ id, children }) =>
  children && (
    <p id={id} role="alert" className="mt-2 text-sm font-medium text-salvus-critical-text">
      {children}
    </p>
  )

const TypeTiles = ({ value, error, onChange }) => (
  <fieldset aria-describedby={error ? 'report-type-error' : undefined}>
    <legend className="mb-2 text-sm font-medium">What is wrong?</legend>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {TYPES.map(({ value: type, label, Icon }) => (
        <label
          key={type}
          className="flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-salvus-border p-2 text-center text-sm font-medium transition-colors duration-150 hover:bg-salvus-surface-hover has-checked:border-salvus-accent has-checked:bg-salvus-accent-bg has-checked:text-salvus-accent-text has-focus-visible:outline-2 has-focus-visible:outline-salvus-accent"
        >
          <input
            type="radio"
            name="report-type"
            value={type}
            checked={value === type}
            onChange={() => onChange(type)}
            className="sr-only"
          />
          <Icon className="h-6 w-6" aria-hidden="true" />
          {label}
        </label>
      ))}
    </div>
    <FieldError id="report-type-error">{error}</FieldError>
  </fieldset>
)

const Place = ({ point, error, onChange }) => {
  const { isAcquiring, requestLocation } = useLocation()
  const [isPicking, setIsPicking] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const name = useAreaName({
    latitude: point?.latitude,
    longitude: point?.longitude,
    landmarkName: point?.name,
    coordinates: point && formatCoordinates(point.latitude, point.longitude),
  })
  const chooseHere = async () => {
    const found = await requestLocation({ timeout: 8000, force: true })
    setHasFailed(found?.latitude == null)
    if (found?.latitude == null) return setIsPicking(true)
    onChange({ latitude: found.latitude, longitude: found.longitude, name: null })
    setIsPicking(false)
  }
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">Where is it?</legend>
      {name && <p className="mb-2 text-sm">{name}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          loading={isAcquiring}
          leftIcon={<LocateFixed className="h-4 w-4" aria-hidden="true" />}
          onClick={chooseHere}
        >
          I am there now
        </Button>
        <Button aria-expanded={isPicking} onClick={() => setIsPicking(!isPicking)}>
          Choose on a map
        </Button>
      </div>
      {hasFailed && (
        <p role="status" className="mt-2 text-sm text-salvus-text-secondary">
          We couldn’t read your location. Choose the place on the map.
        </p>
      )}
      {isPicking && (
        <div className="mt-3">
          <PointPicker value={point} onChange={onChange} />
        </div>
      )}
      <FieldError>{error}</FieldError>
    </fieldset>
  )
}

const Photo = ({ photo, error, onChoose, onRemove }) => {
  const inputRef = useRef(null)
  return (
    <div>
      <p className="mb-2 text-sm font-medium">Photo, if it is safe to take one</p>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Photo of the problem"
        className="hidden"
        onChange={(event) => {
          const [file] = event.target.files
          event.target.value = ''
          if (file) onChoose(file)
        }}
      />
      <div className="flex items-center gap-3">
        {photo && (
          <img
            src={photo.url}
            alt="The photo you chose"
            className="h-16 w-16 rounded-lg border border-salvus-border object-cover"
          />
        )}
        <Button
          leftIcon={<Camera className="h-4 w-4" aria-hidden="true" />}
          onClick={() => inputRef.current.click()}
        >
          {photo ? 'Change photo' : 'Add a photo'}
        </Button>
        {photo && (
          <Button variant="quiet" onClick={onRemove}>
            Remove
          </Button>
        )}
      </div>
      <FieldError>{error}</FieldError>
    </div>
  )
}

/** Report a hazard that threatens nobody right now. Mount it while it is open. */
export const ReportProblemDialog = ({ onClose, onOpenSos }) => {
  const report = useReportProblem()
  const { values, setValue, errors, status } = report
  const isSending = status === 'sending'
  const formRef = useRef(null)
  const send = async () => {
    await report.send()
    // The button is at the bottom, and what is missing may be out of view above it
    requestAnimationFrame(() =>
      formRef.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: 'center' })
    )
  }

  if (status === 'sent') {
    return (
      <Modal
        isOpen
        onClose={onClose}
        title="Report sent"
        footer={
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        }
      >
        <p role="status" className="flex items-start gap-3 text-sm">
          <CircleCheck className="h-5 w-5 shrink-0 text-salvus-safe-text" aria-hidden="true" />
          <span>
            Thank you. A coordinator will read it. Your report number is{' '}
            <strong>{report.incident.ticket_id}</strong>.
          </span>
        </p>
      </Modal>
    )
  }

  if (status === 'photo-failed') {
    return (
      <Modal
        isOpen
        onClose={onClose}
        title="Your report is in, the photo is not"
        footer={
          <>
            <Button onClick={report.skipPhoto}>Go on without it</Button>
            <Button variant="primary" onClick={report.retryPhoto}>
              Send the photo again
            </Button>
          </>
        }
      >
        <p role="alert" className="text-sm">
          The photo could not be uploaded. The coordinators have the rest of your report.
        </p>
      </Modal>
    )
  }

  return (
    <Modal
      isOpen
      onClose={isSending ? undefined : onClose}
      size="lg"
      title="Report a problem"
      footer={
        <>
          <Button onClick={onClose} disabled={isSending}>
            Cancel
          </Button>
          <Button variant="primary" loading={isSending} onClick={send}>
            {isSending ? 'Sending…' : 'Send report'}
          </Button>
        </>
      }
    >
      <div ref={formRef} className={cn('space-y-5', isSending && 'opacity-60')}>
        {errors.form && <Alert variant="critical" title={errors.form} />}
        <p className="text-sm">
          Is someone hurt or in danger?{' '}
          <button
            type="button"
            onClick={onOpenSos}
            className="min-h-11 cursor-pointer font-semibold text-salvus-critical-text underline underline-offset-2"
          >
            Send an SOS instead
          </button>
        </p>
        <TypeTiles
          value={values.type}
          error={errors.type}
          onChange={(type) => setValue('type', type)}
        />
        <Place point={report.point} error={errors.point} onChange={report.setPoint} />
        <FormField label="How bad is it?" htmlFor="report-severity">
          <Select
            id="report-severity"
            value={values.severity}
            onChange={(event) => setValue('severity', event.target.value)}
          >
            {SEVERITIES.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="What do you see? (optional)" htmlFor="report-description">
          <Textarea
            id="report-description"
            rows={3}
            maxLength={1800}
            value={values.description}
            onChange={(event) => setValue('description', event.target.value)}
          />
        </FormField>
        <Photo
          photo={report.photo}
          error={errors.photo}
          onChoose={report.choosePhoto}
          onRemove={report.removePhoto}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="People affected" htmlFor="report-people" error={errors.people}>
            <Input
              id="report-people"
              type="number"
              inputMode="numeric"
              min={1}
              value={values.people}
              onChange={(event) => setValue('people', event.target.value)}
            />
          </FormField>
          <FormField label="Phone, if we may call (optional)" htmlFor="report-phone">
            <Input
              id="report-phone"
              type="tel"
              autoComplete="tel"
              maxLength={20}
              value={values.phone}
              onChange={(event) => setValue('phone', event.target.value)}
            />
          </FormField>
        </div>
      </div>
    </Modal>
  )
}

export default ReportProblemDialog
