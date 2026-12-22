import { Fragment, useId, useRef, useState } from 'react'
import { changedValues, shownFields, validateFields } from '../../lib/formFields'
import { Alert, Button, FormField, Input, Modal, Select } from '../ui'
import { SalvusLeafletMap } from './SalvusLeafletMap'

const Control = ({ field, options, ...props }) => {
  if (field.type === 'select') {
    return (
      <Select {...props}>
        {!field.required || !props.value ? <option value="">Choose…</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    )
  }
  // Numbers stay text inputs: a scroll or an arrow key must not change a position by accident
  const type = { email: 'email', password: 'password' }[field.type] || 'text'
  return (
    <Input
      type={type}
      inputMode={field.type === 'number' ? 'decimal' : undefined}
      autoComplete={field.autoComplete || 'off'}
      {...props}
    />
  )
}

/** The latitude and longitude fields as a map. Typing them works just as well. */
const PositionMap = ({ values, startAt, onPick }) => {
  const lat = Number(values.latitude)
  const lng = Number(values.longitude)
  const isSet = Boolean(values.latitude && values.longitude) && !isNaN(lat) && !isNaN(lng)
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Position</p>
      <div className="isolate h-52 overflow-hidden rounded-xl border border-salvus-border">
        <SalvusLeafletMap
          label="Map to choose the position. You can also type the coordinates below."
          center={isSet ? [lat, lng] : startAt}
          zoom={isSet || startAt ? 13 : undefined}
          pickedPoint={isSet ? { lat, lng } : null}
          onPickPoint={onPick}
          showRecenterBtn={false}
        />
      </div>
      <p className="text-sm text-salvus-text-secondary">
        Tap the map, or type the coordinates below.
      </p>
    </div>
  )
}

/**
 * A dialog that is only a form: add or edit one record. Mount it while it is open.
 * `onSubmit(values)` gets the typed values, or only the changed ones when `initial` is given,
 * and resolves to { success, error } like every call in services/api.js.
 */
export const FormDialog = ({
  title,
  description,
  fields,
  initial = null,
  submitLabel = 'Save',
  submitVariant = 'primary',
  startAt = null,
  onSubmit,
  onClose,
}) => {
  const formId = useId()
  const formRef = useRef(null)
  const [start] = useState(() => ({
    ...Object.fromEntries(fields.map((field) => [field.name, field.defaultValue ?? ''])),
    ...initial,
  }))
  const [values, setValues] = useState(start)
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const shown = shownFields(fields, values)

  const change = (patch) => {
    setValues((current) => ({ ...current, ...patch }))
    setErrors((current) => {
      const left = { ...current }
      Object.keys(patch).forEach((name) => delete left[name])
      return left
    })
  }

  const submit = async (event) => {
    event.preventDefault()
    const found = validateFields(fields, values)
    setErrors(found)
    setFailure(null)
    const firstWrong = shown.find((field) => found[field.name])
    if (firstWrong) {
      formRef.current.elements[firstWrong.name]?.focus()
      return
    }
    const changes = changedValues(fields, values, initial && start)
    if (initial && !Object.keys(changes).length) {
      onClose()
      return
    }
    setIsSaving(true)
    const result = await onSubmit(changes)
    setIsSaving(false)
    if (result.success) onClose()
    else setFailure(result.error?.message || 'It was not saved. Try again.')
  }

  return (
    <Modal
      isOpen
      onClose={isSaving ? undefined : onClose}
      title={title}
      description={description}
      size={fields.length > 4 ? 'xl' : 'md'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant={submitVariant} loading={isSaving}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        ref={formRef}
        onSubmit={submit}
        noValidate
        className="grid gap-4 px-0.5 sm:grid-cols-2"
      >
        {failure && (
          <Alert variant="critical" className="sm:col-span-2">
            {failure}
          </Alert>
        )}
        {shown.map((field) => (
          <Fragment key={field.name}>
            {field.name === 'latitude' && (
              <div className="sm:col-span-2">
                <PositionMap
                  values={values}
                  startAt={startAt}
                  onPick={({ lat, lng }) =>
                    change({ latitude: lat.toFixed(5), longitude: lng.toFixed(5) })
                  }
                />
              </div>
            )}
            <FormField
              className={field.half ? '' : 'sm:col-span-2'}
              label={field.label}
              htmlFor={`${formId}-${field.name}`}
              required={field.required}
              error={errors[field.name]}
              helperText={field.helperText}
            >
              <Control
                id={`${formId}-${field.name}`}
                name={field.name}
                field={field}
                options={field.options}
                required={field.required}
                value={values[field.name]}
                onChange={(event) => change({ [field.name]: event.target.value })}
              />
            </FormField>
          </Fragment>
        ))}
      </form>
    </Modal>
  )
}

export default FormDialog
