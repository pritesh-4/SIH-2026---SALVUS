import { Component } from 'react'
import { Button, LinkButton } from '../ui'

/** The last safety net: a screen that crashed must still show how to get help. */
export class ErrorBoundary extends Component {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, errorInfo) {
    console.error('[Salvus] A screen crashed:', error, errorInfo)
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <main
        role="alert"
        className="flex min-h-dvh flex-col items-center justify-center bg-salvus-bg p-6 text-center text-salvus-text-primary"
      >
        <h1 className="text-h1 font-semibold">Salvus stopped working</h1>
        <p className="mt-2 max-w-sm text-sm text-salvus-text-secondary">
          Load the page again. An SOS you sent stays open. If you are in danger, call 112.
        </p>
        <div className="mt-6 flex gap-3">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Load again
          </Button>
          <LinkButton href="tel:112">Call 112</LinkButton>
        </div>
      </main>
    )
  }
}

export default ErrorBoundary
