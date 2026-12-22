import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'
import { ErrorState, Modal } from '../ui'

const ARROW =
  'grid h-11 w-11 cursor-pointer place-items-center rounded-lg text-salvus-text-secondary hover:bg-salvus-surface-hover'

/** The photos of an incident, one at a time. Left and right arrow keys move between them. */
export const EvidenceLightboxModal = ({
  isOpen,
  onClose,
  incident,
  attachments = [],
  initialIndex = 0,
}) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    size="2xl"
    title={`Photos of ${incident?.ticket_id}`}
    description="Sent by a citizen and not checked."
  >
    {/* Mounted per opening, so it always starts at the chosen photo */}
    <PhotoViewer attachments={attachments} initialIndex={initialIndex} />
  </Modal>
)

const PhotoViewer = ({ attachments, initialIndex }) => {
  const [index, setIndex] = useState(initialIndex)
  const [failedId, setFailedId] = useState(null)
  const count = attachments.length
  const photo = attachments[index % count]

  useEffect(() => {
    if (count < 2) return
    const onKeyDown = (event) => {
      if (event.key === 'ArrowLeft') setIndex((i) => (i + count - 1) % count)
      if (event.key === 'ArrowRight') setIndex((i) => (i + 1) % count)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [count])

  if (!photo) return null
  const uploadedAt = photo.uploaded_at && new Date(photo.uploaded_at).toLocaleString()

  return (
    <div className="space-y-3">
      {failedId === photo.id ? (
        <ErrorState
          title="This photo could not be loaded"
          description="It may have been removed."
          onRetry={() => setFailedId(null)}
        />
      ) : (
        <img
          key={photo.id}
          src={photo.url}
          alt={`Photo ${index + 1} of ${count} from the citizen`}
          onError={() => setFailedId(photo.id)}
          className="mx-auto max-h-[60vh] rounded-lg bg-salvus-muted object-contain"
        />
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {count > 1 && (
          <>
            <button
              type="button"
              className={ARROW}
              aria-label="Previous photo"
              onClick={() => setIndex((index + count - 1) % count)}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <span aria-live="polite" className="tabular-nums">
              {index + 1} of {count}
            </span>
            <button
              type="button"
              className={ARROW}
              aria-label="Next photo"
              onClick={() => setIndex((index + 1) % count)}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </>
        )}
        {uploadedAt && <span className="text-salvus-text-secondary">Sent {uploadedAt}</span>}
        <a
          href={photo.url}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex min-h-11 items-center gap-1.5 font-medium text-salvus-accent-text underline underline-offset-2"
        >
          Full size
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
      </div>
    </div>
  )
}

export default EvidenceLightboxModal
