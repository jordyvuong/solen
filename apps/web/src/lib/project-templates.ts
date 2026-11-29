import { addDays } from './projects'

/**
 * Starting points of the creation screen (Création mockup). Built in for now;
 * saving a project as a template comes with v0.5.
 */
export interface ProjectTemplate {
  id: string
  name: string
  /** Each phase with its exit criteria: a phase closes on proof (ADR 0004). */
  phases: { name: string; weeks: number; criteria: string[] }[]
}

export const TEMPLATES: ProjectTemplate[] = [
  {
    id: 'immersive',
    name: 'Installation immersive',
    phases: [
      { name: 'Cadrage', weeks: 2, criteria: ['Besoins validés par le client', 'Planning validé'] },
      {
        name: 'Conception',
        weeks: 3,
        criteria: ['Maquettes validées par le client', 'Scénario validé'],
      },
      {
        name: 'Production',
        weeks: 4,
        criteria: ['Contenus produits et exportés', 'Recette interne sans bloquant'],
      },
      { name: 'Recette', weeks: 1, criteria: ['Recette passée avec le client'] },
      {
        name: 'Livraison',
        weeks: 1,
        criteria: ['Installation terminée sur site', 'Procès-verbal de livraison signé'],
      },
    ],
  },
  {
    id: 'software',
    name: 'Développement logiciel',
    phases: [
      { name: 'Cadrage', weeks: 1, criteria: ['Besoins validés', 'Devis signé'] },
      { name: 'Conception', weeks: 2, criteria: ['Maquettes validées'] },
      {
        name: 'Développement',
        weeks: 6,
        criteria: ['Fonctionnalités terminées', 'Tests automatisés au vert'],
      },
      {
        name: 'Mise en production',
        weeks: 1,
        criteria: ['Application en production', 'Documentation remise'],
      },
    ],
  },
  {
    id: 'event',
    name: 'Événement',
    phases: [
      { name: 'Préparation', weeks: 4, criteria: ['Lieu réservé', 'Prestataires confirmés'] },
      { name: 'Logistique', weeks: 2, criteria: ['Matériel livré', 'Déroulé du jour J diffusé'] },
      { name: 'Jour J', weeks: 1, criteria: ['Événement tenu', 'Bilan partagé avec le client'] },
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
