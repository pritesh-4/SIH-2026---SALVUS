import { useEffect, useRef, useId, useCallback } from 'react'
import { X } from 'lucide-react'

/**
 * Reusable Calm Modal Component
 *
 * Accessible dialog with focus trapping, auto-focus, backdrop listener,
 * escape key listener, body scroll lock, and clean layout.
 */
export const Modal = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  size = 'md',
  footer = null,
  showCloseButton = true,
  className = '',
}) => {
  const modalRef = useRef(null)
  const previousFocusRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const uniqueId = useId()

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  // Focus trapping: keep Tab cycling within the modal
  const handleTabTrap = useCallback((e) => {
    if (e.key !== 'Tab' || !modalRef.current) return

    const focusableSelectors =
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const focusableElements = modalRef.current.querySelectorAll(focusableSelectors)
    if (focusableElements.length === 0) return

    const firstEl = focusableElements[0]
    const lastEl = focusableElements[focusableElements.length - 1]

    if (e.shiftKey) {
      if (document.activeElement === firstEl) {
        e.preventDefault()
        lastEl.focus()
      }
    } else {
      if (document.activeElement === lastEl) {
        e.preventDefault()
        firstEl.focus()
      }
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return

    // Save previously focused element for restoration on close
    previousFocusRef.current = document.activeElement

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current?.()
        return
      }
      handleTabTrap(e)
    }

    document.addEventListener('keydown', handleKeyDown)
    // Prevent body scroll when modal is open
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    // Auto-focus the modal container ONLY once on initial mount if focus is not already inside
    if (modalRef.current && !modalRef.current.contains(document.activeElement)) {
      modalRef.current.focus()
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = originalOverflow
      // Restore focus to previously focused element on close
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus()
      }
    }
  }, [isOpen, handleTabTrap])

  if (!isOpen) return null

  const sizeClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-2xl',
    '2xl': 'max-w-4xl',
  }

  const titleId = title ? `${uniqueId}-modal-title` : undefined
  const descId = description ? `${uniqueId}-modal-desc` : undefined

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 transition-opacity duration-150 animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose?.()
        }
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className={`flex max-h-[calc(100dvh-2rem)] flex-col bg-salvus-surface border border-salvus-border rounded-2xl w-full p-6 sm:p-7 shadow-xl relative text-salvus-text-primary outline-none ${
          sizeClasses[size] || sizeClasses.md
        } ${className}`}
      >
        {/* Header */}
        {(title || showCloseButton) && (
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-salvus-border">
            <div className="flex-1 min-w-0">
              {title && (
                <h2 id={titleId} className="text-h2 font-semibold text-salvus-text-primary">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descId} className="text-sm text-salvus-text-secondary mt-1">
                  {description}
                </p>
              )}
            </div>
            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-lg text-salvus-text-secondary hover:bg-salvus-surface-hover hover:text-salvus-text-primary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {/* Content */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-4">{children}</div>

        {/* Footer */}
        {footer && (
          <div className="pt-4 border-t border-salvus-border flex items-center justify-end gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
