import { addDays } from './projects'

/**
 * Starting points of the creation screen (Création mockup). Built in for now;
 * saving a project as a template comes with v0.5.
 */
export interface ProjectTemplate {
  id: string
  name: string
  phases: { name: string; weeks: number }[]
}

export const TEMPLATES: ProjectTemplate[] = [
  {
    id: 'immersive',
    name: 'Installation immersive',
    phases: [
      { name: 'Cadrage', weeks: 2 },
      { name: 'Conception', weeks: 3 },
      { name: 'Production', weeks: 4 },
      { name: 'Recette', weeks: 1 },
      { name: 'Livraison', weeks: 1 },
    ],
  },
  {
    id: 'software',
    name: 'Développement logiciel',
    phases: [
      { name: 'Cadrage', weeks: 1 },
      { name: 'Conception', weeks: 2 },
      { name: 'Développement', weeks: 6 },
      { name: 'Mise en production', weeks: 1 },
    ],
  },
  {
    id: 'event',
    name: 'Événement',
    phases: [
      { name: 'Préparation', weeks: 4 },
      { name: 'Logistique', weeks: 2 },
      { name: 'Jour J', weeks: 1 },
    ],
  },
  { id: 'blank', name: 'Projet vide', phases: [] },
]

/** Back to the Friday when a date falls on a weekend: phases end on a working day. */
function workingDay(iso: string) {
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay()
  return weekday === 0 ? addDays(iso, -2) : weekday === 6 ? addDays(iso, -1) : iso
}

/**
 * Dates of phases laid end to end from the project start: each lasts its number
 * of weeks and ends on a working day ("6 – 17 janv." for two weeks from a Monday).
 */
export function schedule(start: string, weeks: number[]) {
  let cursor = start
  return weeks.map((count) => {
    const next = addDays(cursor, count * 7)
    const range = { startDate: cursor, endDate: workingDay(addDays(next, -1)) }
    cursor = next
    return range
  })
}

export function weeksLabel(count: number) {
  return `${count} sem.`
}
