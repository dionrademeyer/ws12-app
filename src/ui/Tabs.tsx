import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface TabOption<T extends string> {
  value: T
  label: string
}

interface TabsProps<T extends string> {
  label: string
  options: TabOption<T>[]
  selected: T
  onChange: (value: T) => void
  children: ReactNode
}

// WAI-ARIA tabs: one tab stop, arrow keys, Home and End move between tabs and select them.
export function Tabs<T extends string>({
  label,
  options,
  selected,
  onChange,
  children,
}: TabsProps<T>) {
  const id = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const panelId = `${id}-panel`
  const tabId = (value: T) => `${id}-tab-${value}`

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = options.findIndex((option) => option.value === selected)
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: options.length - 1,
    }
    const target = moves[event.key]
    if (target === undefined) return
    event.preventDefault()
    const next = options[(target + options.length) % options.length]
    if (!next) return
    onChange(next.value)
    listRef.current?.querySelector<HTMLElement>(`[id="${tabId(next.value)}"]`)?.focus()
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="grid grid-cols-3 gap-1 rounded-full bg-white p-1 shadow-sm ring-1 ring-navy/5 sm:inline-grid sm:self-start"
      >
        {options.map((option) => {
          const active = option.value === selected
          return (
            <button
              key={option.value}
              id={tabId(option.value)}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={panelId}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(option.value)}
              className={`min-h-11 rounded-full px-5 font-semibold ${
                active ? 'bg-indigo text-white' : 'text-navy hover:bg-indigo/10'
              }`}
            >
              {option.label}
            </button>
          )
        })}
      </div>
      <div id={panelId} role="tabpanel" aria-labelledby={tabId(selected)}>
        {children}
      </div>
    </div>
  )
}
