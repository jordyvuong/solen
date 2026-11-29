import { createContext } from 'react'

/** The place on the right of the top bar where a page puts its main action (TopBarAction). */
export const TopBarSlotContext = createContext<HTMLElement | null>(null)
