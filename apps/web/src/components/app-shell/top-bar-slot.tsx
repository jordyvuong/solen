import { useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TopBarSlotContext } from './top-bar-context'

/**
 * A page's main action in the top bar ("Nouvelle tâche" on the board, Tâches
 * mockup). It leaves the bar with the page.
 */
export function TopBarAction({ children }: { children: ReactNode }) {
  const slot = useContext(TopBarSlotContext)
  return slot ? createPortal(children, slot) : null
}
