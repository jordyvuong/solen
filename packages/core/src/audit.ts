/**
 * Actions written to the audit log. Names are stable identifiers stored in the
 * database: add new ones, never rename existing ones.
 */
export const AUDIT_ACTIONS = [
  'auth.sign_in',
  'auth.sign_in_failed',
  'auth.sign_in_rejected',
  'auth.two_factor_failed',
  'auth.password_reset',
  'auth.password_changed',
  'auth.two_factor_enabled',
  'auth.two_factor_disabled',
  'auth.backup_codes_regenerated',
  'member.invited',
  'member.joined',
  'member.removed',
  'member.role_changed',
  'organization.security_updated',
  'project.created',
  'project.updated',
  'project.member_added',
  'project.member_removed',
  'project.member_role_changed',
  'phase.deleted',
  'project.creation_undone',
  'project.trashed',
  'project.restored',
  'project.purged',
  // The whole project taken out of Solen as an archive.
  'project.exported',
  'project.started',
  'project.closed',
  'gate.requested',
  'gate.cancelled',
  'gate.decided',
  'validation.approved',
  'validation.approved_with_reservations',
  'validation.rejected',
  'criterion.waived',
  'phase.approvers_changed',
  'organization.validations_updated',
  'task.deleted',
  'member.invitation_cancelled',
  'file.trashed',
  'file.rejected',
  'file.version_restored',
  'file.restored',
  'file.purged',
  'folder.trashed',
  'folder.restored',
  'folder.purged',
  // Deleted for good, now, by a person from the trash (`*.purged`: by the retention).
  'file.erased',
  'folder.erased',
  'project.erased',
  'task.erased',
  'task.purged',
  'task.restored',
  // The organization's file storage: changed, files copied to the new one, copy stopped.
  'storage.updated',
  'storage.migration_started',
  'storage.migrated',
  'storage.migration_failed',
  // The cahier des charges: a validation asked, withdrawn, and how it ended.
  'document.validation_requested',
  'document.validation_cancelled',
  'document.version_approved',
  'document.version_rejected',
  // A comment on the cahier des charges, deleted (its author's own, or by a manager).
  'document.comment_deleted',
  // A decision kept from Slack, removed from the register.
  'decision.deleted',
  'meeting.deleted',
  'meeting.restored',
  'meeting.erased',
  'meeting.purged',
  // The Slack connector: tokens stored, then removed.
  'slack.connected',
  'slack.disconnected',
] as const

export type AuditAction = (typeof AUDIT_ACTIONS)[number]

/** How a user signed in, recorded with `auth.sign_in`. */
export const SIGN_IN_METHODS = [
  'password',
  'two_factor',
  'magic_link',
  'google',
  'microsoft',
  'oidc',
] as const

export type SignInMethod = (typeof SIGN_IN_METHODS)[number]
