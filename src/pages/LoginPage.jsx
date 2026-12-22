import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, FlaskConical, Phone } from 'lucide-react'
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
  { label: 'As a citizen', email: 'citizen@salvus.demo', password: 'Salvus@Citizen2026' },
  { label: 'As a coordinator', email: 'authority@salvus.demo', password: 'Salvus@Authority2026' },
]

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
  const { login, register, isAuthenticated, isLoading, role } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const formRef = useRef(null)
  const [isSignUp, setIsSignUp] = useState(false)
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
      navigate(role === 'AUTHORITY' ? '/authority' : '/citizen', { replace: true })
    }
  }, [isAuthenticated, isLoading, role, navigate])

  const enter = async (what, request) => {
    setBusy(what)
    setFailure(null)
    const result = await request()
    setBusy(null)
    if (!result.success) setFailure(result.error)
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
        : login(email, values.password)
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
    <div className="flex min-h-dvh flex-col bg-salvus-bg text-salvus-text-primary">
      <div className="flex justify-end p-3">
        <ThemeToggle />
      </div>
      <main className="mx-auto w-full max-w-md flex-1 px-4 pb-10 sm:pt-8">
        <h1 className="text-display font-bold">Salvus</h1>
        <p className="mt-1 text-body-lg text-salvus-text-secondary">
          Get help in a disaster, and coordinate the people who bring it.
        </p>

        <Card className="mt-6 space-y-5">
          <h2 className="text-h2 font-semibold">{isSignUp ? 'Create an account' : 'Sign in'}</h2>
          <Notices isSessionExpired={location.state?.reason === 'SESSION_EXPIRED'} />
          {failure && <Alert variant="critical">{failure}</Alert>}
          <form ref={formRef} onSubmit={submit} noValidate className="space-y-4">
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
              {isSignUp ? 'Sign in' : 'Create an account'}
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
              {DEMO_ACCOUNTS.map(({ label, email, password }) => (
                <Button
                  key={email}
                  loading={busy === label}
                  disabled={Boolean(busy)}
                  onClick={() => enter(label, () => login(email, password))}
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
      </main>
    </div>
  )
}

export default LoginPage
