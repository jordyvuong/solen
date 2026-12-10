import { useEffect, useRef, useSyncExternalStore } from 'react'

// Whether the Plan of the cahier des charges is shown beside the text, on a screen wide
// enough to give it a column (narrower, it is a tab). Kept in the browser (it is a way
// of reading, not a fact about the document), and shared by the page, the key P and Ctrl K.

const KEY = 'ariane.spec-plan'
const listeners = new Set<() => void>()

const read = () => {
  try {
    return window.localStorage.getItem(KEY) !== 'hidden'
  } catch {
    return true
  }
}

function setPlanShown(shown: boolean) {
  try {
    window.localStorage.setItem(KEY, shown ? 'shown' : 'hidden')
  } catch {
    // No storage (private window): the choice holds until the page is left.
  }
  for (const listener of listeners) listener()
}

export const togglePlan = () => setPlanShown(!read())

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  window.addEventListener('storage', onChange)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function usePlanShown() {
  return useSyncExternalStore(subscribe, read, () => true)
}

/** P shows or hides the Plan (`toggle` says how on this screen), unless someone is typing. */
export function usePlanShortcut(toggle: () => void) {
  // The listener is added once; it always calls the latest `toggle`.
  const latest = useRef(toggle)
  useEffect(() => {
    latest.current = toggle
  })
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'p') return
      const target = event.target as HTMLElement | null
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"][data-open]',
        )
      ) {
        return
      }
      event.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
