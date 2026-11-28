import { AnimatePresence, domAnimation, LazyMotion, m, useReducedMotion } from 'motion/react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

// DESIGN.md, Mouvement: layout changes take --duration-slow with --ease-in-out;
// an exit is faster than its entrance.
const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const
const OPEN = { duration: 0.24, ease: EASE_IN_OUT }
const CLOSE = { duration: 0.18, ease: EASE_IN_OUT }

/**
 * Content that unfolds under an element: the height grows to fit, the content
 * fades in, and it follows the content when it changes (one step to the next).
 * Closing plays the reverse with the last content. Reduced motion: fades only.
 */
export function Expand({ children }: { children?: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <AnimatePresence initial={false}>
        {children ? <Panel key="panel">{children}</Panel> : null}
      </AnimatePresence>
    </LazyMotion>
  )
}

/** An element that fades in and out (120 ms) instead of popping, e.g. a row's buttons. */
export function Fade({ children }: { children?: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <AnimatePresence initial={false}>
        {children ? (
          <m.div
            key="fade"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            {children}
          </m.div>
        ) : null}
      </AnimatePresence>
    </LazyMotion>
  )
}

function Panel({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion()
  const inner = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | null>(null)

  useLayoutEffect(() => {
    const element = inner.current
    if (!element) return
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const instant = { duration: 0 }
  return (
    <m.div
      initial={{ height: 0, opacity: 0 }}
      animate={{
        height: height ?? 'auto',
        opacity: 1,
        transition: { height: reduced ? instant : OPEN, opacity: { duration: 0.12 } },
      }}
      exit={{
        height: 0,
        opacity: 0,
        transition: { height: reduced ? instant : CLOSE, opacity: { duration: 0.12 } },
      }}
      // Wider by the 3 px focus ring on each side, which overflow-hidden would cut.
      className="-mx-1 -mb-1 overflow-hidden"
    >
      {/* Padding inside the measured box, so the gap opens and closes with it. */}
      <div ref={inner} className="px-1 pt-4 pb-1">
        {children}
      </div>
    </m.div>
  )
}
