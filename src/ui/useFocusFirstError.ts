import { useEffect, useRef, useState, type RefObject } from 'react'

// After a submit that found errors, moves focus to the first field marked aria-invalid, once
// the errors are drawn. Call the returned function when a submit is refused.
export function useFocusFirstError<T extends HTMLElement>(): [RefObject<T | null>, () => void] {
  const ref = useRef<T>(null)
  const [refused, setRefused] = useState(0)

  useEffect(() => {
    if (refused === 0) return
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refused])

  return [ref, () => setRefused((count) => count + 1)]
}
