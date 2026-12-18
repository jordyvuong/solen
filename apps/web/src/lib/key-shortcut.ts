import { useEffect, useRef } from 'react'

/**
 * A bare letter key (P, D, A…) runs `handler`, unless someone is typing or a dialog or
 * menu is open. The listener is added once and always calls the latest `handler`.
 */
export function useKeyShortcut(key: string, handler: () => void, enabled = true) {
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    if (!enabled) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      // Some layouts type a sign with Shift ("/" on a French keyboard); not a letter.
      if (event.shiftKey && /[a-z]/.test(key)) return
      if (event.key.toLowerCase() !== key) return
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
  }, [key, enabled])
}
