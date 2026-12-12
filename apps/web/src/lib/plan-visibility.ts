import { useSyncExternalStore } from 'react'
import { useKeyShortcut } from './key-shortcut'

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
  useKeyShortcut('p', toggle)
}
