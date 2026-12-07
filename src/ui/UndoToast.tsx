interface UndoToastProps {
  message: string
  undoLabel: string
  // The accessible name of the button, when the short label needs more context.
  undoDescription?: string
  onUndo: () => void
}

// A short message above the bottom navigation with an Undo button, for a change that waits a
// few seconds before it is sent.
export function UndoToast({ message, undoLabel, undoDescription, onUndo }: UndoToastProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-4 lg:bottom-8">
      <div
        role="status"
        className="on-dark pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-2xl bg-navy py-2 pr-2 pl-4 text-white shadow-xl"
      >
        <p className="font-semibold">{message}</p>
        <button
          type="button"
          onClick={onUndo}
          aria-label={undoDescription}
          className="min-h-11 shrink-0 rounded-full px-4 font-bold text-gold hover:bg-white/10"
        >
          {undoLabel}
        </button>
      </div>
    </div>
  )
}
