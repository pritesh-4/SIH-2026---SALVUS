import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ClipboardList, Eye, EyeOff, FlaskConical, House, Phone, Siren } from 'lucide-react'
import {
  Alert,
  Button,
  Card,
  FormField,
  Input,
  LinkButton,
  LoadingState,
  ThemeToggle,
} from '../components/ui'
import { useAuth } from '../hooks/useAuth'
import { loadEmergencyCache } from '../lib/emergencyCache'
import { validateFields } from '../lib/formFields'
import { landingPath } from '../lib/landingPath'
import { fetchDemoMode } from '../services/api'

const EMAIL = { name: 'email', type: 'email', required: true }
const SIGN_IN_FIELDS = [EMAIL, { name: 'password', type: 'password', required: true }]
const SIGN_UP_FIELDS = [
  { name: 'name', required: true },
  EMAIL,
  { name: 'password', type: 'password', required: true, minLength: 10 },
]

// Public practice accounts (docs/DEMO.md). They exist only on a server in demo mode
const DEMO_ACCOUNTS = [
  {
    label: 'As a citizen',
    email: 'citizen@salvus.demo',
    password: 'Salvus@Citizen2026',
    portal: 'CITIZEN',
  },
  {
    label: 'As a coordinator',
    email: 'authority@salvus.demo',
    password: 'Salvus@Authority2026',
    portal: 'AUTHORITY',
  },
]

const FEATURES = [
  {
    Icon: Siren,
    title: 'Send an SOS',
    text: 'Your place goes with it, and you follow the rescue team on a map.',
  },
  {
    Icon: House,
    title: 'Find a safe place',
    text: 'Shelters, hospitals and official warnings near you.',
  },
  {
    Icon: ClipboardList,
    title: 'Coordinate the rescue',
    text: 'Coordinators see every report on one map and send the right unit.',
  },
]

const PORTALS = [
  { value: 'CITIZEN', label: 'Citizen' },
  { value: 'AUTHORITY', label: 'Coordinator' },
]
const PORTAL_KEY = 'salvus_login_portal'

/** The side they were on the way to, or else the one they opened last on this device. */
const firstPortal = (cameFrom = '') => {
  if (cameFrom.startsWith('/authority')) return 'AUTHORITY'
  if (cameFrom.startsWith('/citizen')) return 'CITIZEN'
  return localStorage.getItem(PORTAL_KEY) === 'AUTHORITY' ? 'AUTHORITY' : 'CITIZEN'
}

const PortalChoice = ({ value, onChange }) => (
  <fieldset>
    <legend className="mb-2 text-sm font-medium">Sign in as</legend>
    <div className="grid grid-cols-2 gap-2">
      {PORTALS.map((portal) => (
        <label
          key={portal.value}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-salvus-border px-3 text-sm font-medium hover:bg-salvus-surface-hover has-checked:border-salvus-accent has-checked:bg-salvus-info-bg has-focus-visible:outline-2 has-focus-visible:outline-salvus-accent"
        >
          <input
            type="radio"
            name="portal"
            value={portal.value}
            checked={value === portal.value}
            onChange={() => onChange(portal.value)}
            className="h-4 w-4 accent-salvus-accent"
          />
          {portal.label}
        </label>
      ))}
    </div>
  </fieldset>
)

const Notices = ({ isSessionExpired }) => {
  const [hasOpenSos] = useState(() => Boolean(loadEmergencyCache()?.incidentId))
  if (hasOpenSos) {
    return (
      <Alert variant="warning" title="You have an open SOS">
        It stays open. Sign in to follow it, or call 112.
      </Alert>
    )
  }
  return isSessionExpired ? (
    <Alert variant="info" title="Please sign in again">
      You were signed out to keep your account safe.
    </Alert>
  ) : null
}

const LoginPage = () => {
  const { login, register, isAuthenticated, isLoading, role, isSessionExpired } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const formRef = useRef(null)
  const [isSignUp, setIsSignUp] = useState(false)
  const [portal, setPortal] = useState(() => firstPortal(location.state?.from?.pathname))
  const [isDemoServer, setIsDemoServer] = useState(false)
  const [values, setValues] = useState({ name: '', email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState(null)
  const [isVisible, setIsVisible] = useState(false)
  const [busy, setBusy] = useState(null) // form, or the label of a demo account

  useEffect(() => {
    fetchDemoMode().then((isDemo) => setIsDemoServer(isDemo === true))
  }, [])

  useEffect(() => {
    if (isAuthenticated && !isLoading) {
      navigate(landingPath(role, location.state?.from), { replace: true })
    }
  }, [isAuthenticated, isLoading, role, navigate, location.state])

  const enter = async (what, request) => {
    setBusy(what)
    setFailure(null)
    const result = await request()
    setBusy(null)
    if (!result.success) setFailure(result.error)
  }

  const signIn = async (email, password, side) => {
    const result = await login(email, password, side)
    if (result.success) localStorage.setItem(PORTAL_KEY, side)
    return result
  }

  const submit = (event) => {
    event.preventDefault()
    const fields = isSignUp ? SIGN_UP_FIELDS : SIGN_IN_FIELDS
    const found = validateFields(fields, values)
    setErrors(found)
    const firstWrong = fields.find(({ name }) => found[name])
    if (firstWrong) {
      formRef.current.elements[firstWrong.name].focus()
      return
    }
    const email = values.email.trim()
    enter('form', () =>
      isSignUp
        ? register(values.name.trim(), email, values.password)
        : signIn(email, values.password, portal)
    )
  }

  const field = (name) => ({
    id: `login-${name}`,
    name,
    required: true,
    value: values[name],
    onChange: (event) => setValues({ ...values, [name]: event.target.value }),
  })

  if (isLoading) return <LoadingState label="Signing you in…" className="min-h-dvh" />

  const EyeIcon = isVisible ? EyeOff : Eye
  return (
    <main className="relative min-h-dvh bg-salvus-bg text-salvus-text-primary lg:grid lg:grid-cols-2">
      <div className="flex justify-end p-3 lg:absolute lg:right-3 lg:top-3 lg:p-0">
        <ThemeToggle />
      </div>
      <header className="mx-auto w-full max-w-md px-4 sm:pt-8 lg:flex lg:max-w-none lg:flex-col lg:justify-center lg:border-r lg:border-salvus-accent-border lg:bg-salvus-accent-bg lg:px-16 lg:py-10">
        <h1 className="text-display font-bold lg:text-5xl">Salvus</h1>
        <p className="mt-1 max-w-md text-body-lg text-salvus-text-secondary lg:mt-4 lg:text-xl">
          Get help in a disaster, and coordinate the people who bring it.
        </p>
        <ul className="mt-10 hidden max-w-lg space-y-7 lg:block">
          {FEATURES.map(({ Icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <Icon
                className="mt-0.5 h-6 w-6 shrink-0 text-salvus-accent-text"
                aria-hidden="true"
              />
              <span>
                <strong className="block text-body-lg font-semibold">{title}</strong>
                <span className="text-salvus-text-secondary">{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </header>
      <div className="mx-auto w-full max-w-md px-4 pb-10 lg:self-center lg:pt-16">
        <Card className="mt-6 space-y-5">
          <h2 className="text-h2 font-semibold">{isSignUp ? 'Create an account' : 'Sign in'}</h2>
          <Notices isSessionExpired={isSessionExpired} />
          {failure && <Alert variant="critical">{failure}</Alert>}
          <form ref={formRef} onSubmit={submit} noValidate className="space-y-4">
            {!isSignUp && (
              <PortalChoice
                value={portal}
                onChange={(side) => {
                  setPortal(side)
                  setFailure(null)
                }}
              />
            )}
            {isSignUp && (
              <FormField label="Full name" htmlFor="login-name" error={errors.name}>
                <Input {...field('name')} autoComplete="name" />
              </FormField>
            )}
            <FormField label="Email" htmlFor="login-email" error={errors.email}>
              <Input {...field('email')} type="email" autoComplete="email" />
            </FormField>
            <div className="relative">
              <FormField
                label="Password"
                htmlFor="login-password"
                error={errors.password}
                helperText={isSignUp ? 'At least 10 characters' : undefined}
              >
                <Input
                  {...field('password')}
                  type={isVisible ? 'text' : 'password'}
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                />
              </FormField>
              <button
                type="button"
                aria-pressed={isVisible}
                onClick={() => setIsVisible(!isVisible)}
                className="absolute -top-3 right-0 flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-medium text-salvus-info-text"
              >
                <EyeIcon className="h-4 w-4" aria-hidden="true" />
                {isVisible ? 'Hide' : 'Show'}
                <span className="sr-only"> password</span>
              </button>
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={busy === 'form'}
              disabled={Boolean(busy)}
            >
              {isSignUp ? 'Create account' : 'Sign in'}
            </Button>
          </form>
          {!isSignUp && portal === 'AUTHORITY' && (
            <p className="text-sm text-salvus-text-secondary">
              Coordinator accounts are added by another coordinator, on the Team page.
            </p>
          )}
          <p className="text-sm">
            {isSignUp ? 'Have an account?' : 'New here?'}{' '}
            <button
              type="button"
              onClick={() => {
                setIsSignUp(!isSignUp)
                setErrors({})
                setFailure(null)
              }}
              className="min-h-11 cursor-pointer font-semibold text-salvus-info-text underline underline-offset-2"
            >
              {isSignUp ? 'Sign in' : 'Create a citizen account'}
            </button>
          </p>
        </Card>

        {isDemoServer && (
          <section className="mt-6">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
              [SIMULATION] Try it with practice data
            </h2>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map(({ label, email, password, portal: side }) => (
                <Button
                  key={email}
                  loading={busy === label}
                  disabled={Boolean(busy)}
                  onClick={() => enter(label, () => signIn(email, password, side))}
                >
                  {label}
                </Button>
              ))}
            </div>
          </section>
        )}
        <LinkButton href="tel:112" Icon={Phone} className="mt-6 w-full">
          In danger now? Call 112
        </LinkButton>
      </div>
    </main>
  )
}

export default LoginPage
