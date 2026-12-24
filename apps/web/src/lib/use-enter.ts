import { useEffect } from 'react'

/** Enter opens what the band shows, when no control has the keys. */
export function useEnter(handler: () => void) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.defaultPrevented || event.target !== document.body) return
      event.preventDefault()
      handler()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })
}
