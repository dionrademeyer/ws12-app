import { useEffect, useRef } from 'react'

interface UndoToastProps {
  // The toast shows while there is a message. The live region is always in the page, so a new
  // message is announced reliably.
  message: string | null
  // Changes for each new change that can be undone, so focus moves to Undo every time.
  openKey: string | null
  undoLabel: string
  // The accessible name of the button, when the short label needs more context.
  undoDescription?: string
  onUndo: () => void
  // The countdown stops while the toast has focus or the pointer is over it.
  onHoldChange: (held: boolean) => void
}

// A short message above the bottom navigation with an Undo button, for a change that waits a
// few seconds before it is sent. Focus moves to Undo when the toast opens.
export function UndoToast({
  message,
  openKey,
  undoLabel,
  undoDescription,
  onUndo,
  onHoldChange,
}: UndoToastProps) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const holds = useRef({ focus: false, hover: false })

  useEffect(() => {
    if (openKey !== null) buttonRef.current?.focus()
  }, [openKey])

  function hold(kind: 'focus' | 'hover', on: boolean) {
    const before = holds.current.focus || holds.current.hover
    holds.current = { ...holds.current, [kind]: on }
    const after = holds.current.focus || holds.current.hover
    if (before !== after) onHoldChange(after)
  }

  useEffect(() => {
    if (message === null) holds.current = { focus: false, hover: false }
  }, [message])

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-4 lg:bottom-8">
      <div role="status" aria-live="polite" className="w-full max-w-md empty:hidden">
        {message !== null && (
          <div
            onFocus={() => hold('focus', true)}
            onBlur={() => hold('focus', false)}
            onMouseEnter={() => hold('hover', true)}
            onMouseLeave={() => hold('hover', false)}
            className="on-dark pointer-events-auto flex items-center justify-between gap-3 rounded-2xl bg-navy py-2 pr-2 pl-4 text-white shadow-xl"
          >
            <p className="font-semibold">{message}</p>
            <button
              ref={buttonRef}
              type="button"
              onClick={onUndo}
              aria-label={undoDescription}
              className="min-h-11 shrink-0 rounded-full px-4 font-bold text-gold hover:bg-white/10"
            >
              {undoLabel}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
