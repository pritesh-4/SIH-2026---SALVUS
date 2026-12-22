/**
 * The logic behind FormDialog. A field is
 * { name, label, type, required, min, max, minLength, integer, options, helperText, showIf, check,
 * clearable }. Emptying a field sends nothing, unless it is a list or `clearable`.
 * Values are kept as the strings the inputs hold and become numbers or lists only when sent.
 */

const isShown = (field, values) => !field.showIf || field.showIf(values)
export const shownFields = (fields, values) => fields.filter((field) => isShown(field, values))

const isBlank = (value) => String(value ?? '').trim() === ''

const errorOf = (field, values) => {
  const value = values[field.name]
  if (isBlank(value)) {
    if (!field.required) return null
    return field.type === 'select' ? 'Choose one' : 'Fill this in'
  }
  if (field.type === 'number') {
    const number = Number(value)
    if (!Number.isFinite(number)) return 'Use a number'
    if (field.integer && !Number.isInteger(number)) return 'Use a whole number'
    if (field.min != null && number < field.min) return `Must be ${field.min} or more`
    if (field.max != null && number > field.max) return `Must be ${field.max} or less`
  }
  if (field.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim())) {
    return 'Use an email address, like name@example.com'
  }
  if (field.minLength && value.length < field.minLength) {
    return `Use ${field.minLength} characters or more`
  }
  return field.check?.(values) || null
}

/** { fieldName: message } for every shown field that is not right yet */
export const validateFields = (fields, values) =>
  Object.fromEntries(
    shownFields(fields, values)
      .map((field) => [field.name, errorOf(field, values)])
      .filter(([, message]) => message)
  )

const toSend = (field, value) => {
  if (field.type === 'number') return Number(value)
  if (field.type === 'list') {
    return String(value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  }
  // A password is sent exactly as it was typed
  return field.type === 'password' ? value : String(value ?? '').trim()
}

/**
 * What to send. With `initial`, only what changed, so saving an old form does not undo
 * something that moved on meanwhile, such as a unit's position or the free beds.
 */
export const changedValues = (fields, values, initial = null) =>
  Object.fromEntries(
    shownFields(fields, values)
      .filter(({ name, type, clearable }) =>
        initial
          ? String(values[name] ?? '') !== String(initial[name] ?? '') &&
            (type === 'list' || clearable || !isBlank(values[name]))
          : !isBlank(values[name])
      )
      .map((field) => [field.name, toSend(field, values[field.name])])
  )
