import { createContext, useContext } from 'react'

/** Opens the "Nouveau projet" window (components/new-project-dialog.tsx). */
export const OpenNewProject = createContext<() => void>(() => {})

/** From the menu, the Ctrl K palette or an empty state. */
export function useNewProject() {
  return useContext(OpenNewProject)
}
