import { useEffect, useState } from 'react'

/**
 * Fades the bottom of a scrolling element while more content waits below (with the
 * `scroll-fade-y` class), instead of cutting it off. Returns the callback ref
 * to put on the element.
 */
export function useScrollFade<T extends HTMLElement>() {
  const [node, setNode] = useState<T | null>(null)
  useEffect(() => {
    if (!node) return
    function update() {
      if (!node) return
      const more = node.scrollHeight - node.clientHeight > 1
      const atEnd = node.scrollTop + node.clientHeight >= node.scrollHeight - 1
      node.style.setProperty('--fade-bottom', more && !atEnd ? '28px' : '0px')
    }
    update()
    node.addEventListener('scroll', update, { passive: true })
    const resized = new ResizeObserver(update)
    resized.observe(node)
    const changed = new MutationObserver(update)
    changed.observe(node, { childList: true, subtree: true })
    return () => {
      node.removeEventListener('scroll', update)
      resized.disconnect()
      changed.disconnect()
    }
  }, [node])
  return setNode
}
