import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, type OrgRole } from '@repo/core'
import { z } from 'zod'
import { ApiError } from './api'

export const ROLE_LABELS: Record<OrgRole, string> = {
  admin: 'Administrateur',
  executive: 'Direction',
  member: 'Membre',
}

export const fields = {
  email: z.email('Saisissez une adresse e-mail valide.'),
  name: z.string().trim().min(1, 'Saisissez votre nom.').max(100, '100 caractères au maximum.'),
  currentPassword: z.string().min(1, 'Saisissez votre mot de passe.'),
  newPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Au moins ${PASSWORD_MIN_LENGTH} caractères.`)
    .max(PASSWORD_MAX_LENGTH, `${PASSWORD_MAX_LENGTH} caractères au maximum.`),
}

export const PASSWORD_HINT = `Au moins ${PASSWORD_MIN_LENGTH} caractères.`

const AUTH_MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Adresse e-mail ou mot de passe incorrect.',
  EMAIL_NOT_VERIFIED: 'Adresse non vérifiée : un lien de confirmation vient de vous être envoyé.',
  INVALID_TOKEN: 'Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.',
  PASSWORD_TOO_SHORT: `Au moins ${PASSWORD_MIN_LENGTH} caractères.`,
  USER_ALREADY_MEMBER_OF_THIS_ORGANIZATION: 'Vous faites déjà partie de cette organisation.',
  already_set_up: 'Ariane est déjà installé. Connectez-vous.',
  account_exists:
    'Un compte existe déjà pour cette adresse. Connectez-vous pour rejoindre l’équipe.',
  invitation_not_found: 'Cette invitation a expiré ou a déjà été utilisée.',
}

/** A French message for an error from Better Auth (`{ code, status }`) or from the API. */
export function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    return AUTH_MESSAGES[error.code] ?? defaultMessage(error.status)
  }
  if (error && typeof error === 'object' && 'status' in error) {
    const { code, status } = error as { code?: string; status: number }
    return (code && AUTH_MESSAGES[code]) || defaultMessage(status)
  }
  return 'Impossible de joindre le serveur. Vérifiez votre connexion.'
}

function defaultMessage(status: number) {
  if (status === 429) return 'Trop de tentatives. Réessayez dans une minute.'
  if (status >= 500) return 'Le serveur a rencontré un problème. Réessayez dans un instant.'
  return 'La demande n’a pas abouti. Vérifiez les champs et réessayez.'
}

/** "de Atelier Nord" → "d’Atelier Nord": French elision before a vowel sound. */
export function ofName(name: string) {
  return /^[aeiouyàâäéèêëîïôöùûü]/i.test(name) ? `d’${name}` : `de ${name}`
}
