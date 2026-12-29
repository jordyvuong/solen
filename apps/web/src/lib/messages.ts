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
  already_set_up: 'Solen est déjà installé. Connectez-vous.',
  account_exists:
    'Un compte existe déjà pour cette adresse. Connectez-vous pour rejoindre l’équipe.',
  invitation_not_found: 'Cette invitation a expiré ou a déjà été utilisée.',
  // Two-factor authentication
  INVALID_CODE: 'Code incorrect. Vérifiez l’heure de votre téléphone et réessayez.',
  INVALID_BACKUP_CODE: 'Code de secours incorrect ou déjà utilisé.',
  INVALID_TWO_FACTOR_COOKIE: 'La vérification a expiré. Reconnectez-vous.',
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'Trop d’essais. Reconnectez-vous pour recommencer.',
  ACCOUNT_LOCKED: 'Trop d’essais : compte bloqué pendant 15 minutes.',
  INVALID_PASSWORD: 'Mot de passe incorrect.',
  TWO_FACTOR_SETUP_REQUIRED:
    'Votre organisation exige la double authentification. Activez-la pour continuer.',
  two_factor_setup_required:
    'Votre organisation exige la double authentification. Activez-la pour continuer.',
  two_factor_not_enabled:
    'Activez d’abord la double authentification sur votre propre compte (Mon compte).',
  invalid_domain: 'Un des domaines n’est pas valide (exemple : atelier-nord.fr).',
  public_domain:
    'Les messageries publiques (Gmail, Outlook, Orange…) ne peuvent pas être autorisées : tous leurs utilisateurs pourraient entrer.',
  forbidden: 'Vous n’avez pas les droits pour cette action.',
  too_many_attempts: 'Trop d’essais. Patientez une minute.',
  slack_bot_token: 'Slack refuse le jeton du bot. Copiez celui qui commence par xoxb-.',
  slack_app_token:
    'Slack refuse le jeton d’application. Il commence par xapp- et porte connections:write.',
  slack_not_connected: 'Slack n’est pas connecté.',
  slack_unreachable: 'Slack ne répond pas. Réessayez dans un instant.',
  slack_unavailable: 'Le compte rendu n’a pas pu partir vers Slack. Réessayez dans un instant.',
  slack_channel_not_found: 'Ce canal n’existe plus, ou Solen n’y est pas invité.',
  project_manager_required: 'Un projet garde toujours au moins un chef de projet.',
  already_member: 'Cette personne fait déjà partie du projet.',
  not_organization_member: 'Seuls les membres de l’organisation peuvent rejoindre un projet.',
  owner_not_in_project: 'Le responsable d’une phase doit faire partie du projet.',
  invalid_dates: 'La fin doit venir après le début.',
  project_closed: 'Ce projet est clôturé : il ne se modifie plus.',
  phase_locked: 'Cette phase est en validation ou terminée : elle ne se modifie plus.',
  no_criteria: 'Ajoutez au moins un critère de sortie avant de demander la validation.',
  gate_pending: 'Une demande de validation est déjà en attente sur ce projet.',
  gate_not_pending: 'Cette demande a déjà été décidée ou retirée.',
  gate_blocked: 'Chaque critère doit être coché ou levé avant de valider.',
  comment_required: 'Expliquez votre refus dans le commentaire.',
  reservations_required: 'Indiquez au moins une réserve.',
  already_decided: 'Vous avez déjà donné votre décision.',
  approver_not_eligible: 'Un valideur doit être valideur ou chef de projet sur ce projet.',
  not_approved: 'Le lancement de ce projet doit d’abord être approuvé.',
  no_phases: 'Ajoutez au moins une phase avant de démarrer le projet.',
  not_accepted: 'La recette doit être validée avant de clôturer le projet.',
  already_accepted: 'La recette de ce projet est déjà validée.',
  no_gate_to_request: 'Il n’y a rien à faire valider à cette étape du projet.',
  nothing_to_validate: 'Écrivez le texte ou ajoutez un document de référence avant de valider.',
  unchanged: 'Rien n’a changé depuis la dernière version validée.',
  version_pending: 'Une validation du cahier des charges est déjà en attente.',
  version_not_pending: 'Cette demande a déjà été décidée ou retirée.',
  document_unreadable:
    'Le texte en cours ne peut pas être lu. Rechargez la page, puis demandez à nouveau.',
  file_held:
    'Ce fichier est retenu par une version du cahier des charges : il ne peut pas être effacé.',
  validate_directly: 'Personne d’autre ne valide cette phase : validez-la directement.',
  no_current_phase: 'Aucune phase n’est en cours.',
  too_many_criteria: 'Une phase compte au plus 20 critères.',
  code_taken: 'Un autre projet de l’organisation a déjà ce code. Choisissez-en un autre.',
  undo_expired: 'Ce projet ne peut plus être annulé : il a été créé il y a plus de dix minutes.',
  too_many_phases: 'Un projet compte au plus 30 phases.',
  assignee_not_in_project: 'Le responsable d’une tâche doit faire partie du projet.',
  phase_not_in_project: 'Cette étape n’appartient pas au projet.',
  criterion_not_in_phase: 'Une tâche ne peut prouver qu’un critère de son étape.',
  blocker_not_in_project: 'Une tâche ne peut attendre qu’une tâche du même projet.',
  dependency_cycle: 'Ces tâches s’attendraient l’une l’autre : choisissez-en une autre.',
  too_many_items: 'Une tâche compte au plus 50 sous-tâches.',
  invalid_name: 'Ce nom n’est pas valide.',
  name_taken: 'Un fichier ou un dossier porte déjà ce nom ici.',
  file_too_large: 'Ce fichier dépasse la taille maximale acceptée par le serveur.',
  folder_not_found: 'Ce dossier n’existe plus.',
  folder_into_itself: 'Un dossier ne peut pas aller dans lui-même.',
  default_folder: 'Les dossiers par défaut du projet restent en place.',
  file_infected: 'L’antivirus a détecté une menace dans ce fichier : il a été refusé.',
  antivirus_unavailable:
    'L’antivirus ne répond pas : le dépôt est refusé par précaution. Réessayez dans un instant.',
  blocked_file_type: 'Les programmes et scripts (.exe, .bat, .ps1…) ne peuvent pas être déposés.',
  unsupported_media_type: 'Ce dépôt n’a pas pu être lu. Réessayez depuis Solen.',
  too_deep: 'Les dossiers s’imbriquent sur douze niveaux au plus.',
  path_too_long: 'Ce chemin est trop long pour le disque : raccourcissez des noms de dossiers.',
  email_unavailable:
    'Les e-mails ne partent pas pour le moment : le compte rendu n’a pas été envoyé. Réessayez dans un instant.',
  bad_origin: 'Cette demande ne vient pas de Solen : elle a été refusée.',
  cannot_change_own_role: 'Un autre administrateur doit changer votre rôle.',
  last_admin: 'L’organisation garde toujours au moins un administrateur.',
  cannot_remove_self: 'Un autre administrateur doit vous retirer de l’organisation.',
  successor_required: 'Choisissez qui reprend chacun de ses projets.',
  document_changed: 'Quelqu’un d’autre a modifié ce document pendant que vous l’écriviez.',
  document_too_large: 'Ce document est trop volumineux pour être enregistré.',
  storage_migrating:
    'Les fichiers de l’organisation sont en cours de déplacement vers un autre stockage : rien ne peut être déposé ni modifié pour l’instant.',
  storage_managed_by_env:
    'L’hébergeur a fixé le stockage dans le fichier .env : il ne se change pas ici.',
  storage_test_failed: 'Le stockage ne répond plus : refaites le test.',
  secret_required: 'Saisissez le mot de passe ou la clé secrète.',
  invalid_successor: 'Le nouveau chef de projet doit être un autre membre de l’organisation.',
}

/**
 * Errors returned in the URL (`/connexion?error=…`) after Google, Microsoft, the
 * company SSO or a sign-in link.
 */
const SIGN_IN_REDIRECT_MESSAGES: Record<string, string> = {
  not_invited: 'Cette adresse n’a pas été invitée. Demandez une invitation à votre administrateur.',
  email_not_verified:
    'Votre fournisseur ne confirme pas cette adresse e-mail. Connectez-vous avec votre mot de passe.',
  account_not_linked:
    'Un compte existe déjà pour cette adresse. Connectez-vous avec votre mot de passe.',
  signup_disabled:
    'Cette adresse n’a pas été invitée. Demandez une invitation à votre administrateur.',
  access_denied: 'Connexion annulée.',
  INVALID_TOKEN: 'Ce lien de connexion a expiré ou a déjà servi. Demandez-en un nouveau.',
  EXPIRED_TOKEN: 'Ce lien de connexion a expiré. Demandez-en un nouveau.',
  two_factor_required:
    'Votre compte est protégé par la double authentification : connectez-vous avec votre mot de passe.',
}

export function signInRedirectMessage(code: string) {
  return SIGN_IN_REDIRECT_MESSAGES[code] ?? 'La connexion n’a pas abouti. Réessayez.'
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
