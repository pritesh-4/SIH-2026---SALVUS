import { useEffect, useRef, useState } from 'react'
import { Square, Volume2 } from 'lucide-react'
import { playTestEmergencySiren } from '../../../lib/emergencyAudio'
import { Button, Card } from '../../ui'

/** Play the alarm once, to hear if the phone is loud enough. */
export const AlarmSound = () => {
  const [isPlaying, setIsPlaying] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const stopRef = useRef(null)
  useEffect(() => () => stopRef.current?.(), [])

  const toggle = () => {
    if (isPlaying) {
      stopRef.current?.()
      setIsPlaying(false)
      return
    }
    setHasFailed(false)
    stopRef.current = playTestEmergencySiren({
      onStart: () => setIsPlaying(true),
      onEnd: () => setIsPlaying(false),
      onError: () => {
        setIsPlaying(false)
        setHasFailed(true)
      },
    })
  }

  const Icon = isPlaying ? Square : Volume2
  return (
    <Card>
      <h2 className="text-h3 font-semibold">Alarm sound</h2>
      <p className="mt-2 text-sm text-salvus-text-secondary">
        Check that your device is loud enough. It plays for two seconds.
      </p>
      <Button
        className="mt-3"
        leftIcon={<Icon className="h-4 w-4" aria-hidden="true" />}
        onClick={toggle}
      >
        {isPlaying ? 'Stop' : 'Play the alarm'}
      </Button>
      {hasFailed && (
        <p role="alert" className="mt-2 text-sm text-salvus-critical-text">
          Your browser blocked the sound. Tap the button again.
        </p>
      )}
    </Card>
  )
}

export default AlarmSound
