import { useEffect } from 'react'

/**
 * A link or button focused by a click (the menu entry of the page just opened)
 * lights its keyboard focus ring as soon as a shortcut key is pressed, which
 * looks like the shortcut selected it. Such a key lets go of the focus; people
 * who reached the element with Tab keep theirs.
 */
export function usePointerFocusRelease() {
  useEffect(() => {
    let byPointer = false
    const onPointerDown = () => {
      byPointer = true
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // Moving or acting with the keyboard: the focus is theirs now.
      if (event.key.length > 1 || event.key === ' ' || event.ctrlKey || event.metaKey) {
        byPointer = false
        return
      }
      const active = document.activeElement
      if (
        byPointer &&
        active instanceof HTMLElement &&
        active.matches('a[href], button') &&
        !active.closest('[role="menu"], [role="listbox"], [role="dialog"]')
      ) {
        active.blur()
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])
}
