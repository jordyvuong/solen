import {
  canEditProject,
  canViewProject,
  isProjectRole,
  isReadOnly,
  type OrgRole,
  type ProjectAccess,
  type ProjectRole,
} from '@repo/core'
import { schema, type Database } from '@repo/db'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { HttpError } from './errors'
import { activeRole, type Session } from './session'

/** Who is asking, in which organization: the base of every business query. */
export interface Scope {
  organizationId: string
  userId: string
  orgRole: OrgRole
}

export async function scopeOf(db: Database, session: Session): Promise<Scope> {
  const { organizationId, role } = await activeRole(db, session)
  return { organizationId, userId: session.user.id, orgRole: role }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Loads a project of the scope's organization with the caller's access to it.
 * Unknown, other organization's and invisible projects all answer 404, so an id
 * never reveals that a project exists. A project in the trash is unknown too,
 * unless `trashed` asks for one (to restore it).
 */
export async function loadProject(
  db: Database,
  scope: Scope,
  projectId: string,
  { trashed = false }: { trashed?: boolean } = {},
) {
  if (!UUID.test(projectId)) throw new HttpError(404, 'not_found')
  const [row] = await db
    .select({ project: schema.project, projectRole: schema.projectMember.role })
    .from(schema.project)
    .leftJoin(
      schema.projectMember,
      and(
        eq(schema.projectMember.projectId, schema.project.id),
        eq(schema.projectMember.userId, scope.userId),
      ),
    )
    .where(
      and(
        eq(schema.project.id, projectId),
        eq(schema.project.organizationId, scope.organizationId),
        trashed ? isNotNull(schema.project.deletedAt) : isNull(schema.project.deletedAt),
      ),
    )
    .limit(1)
  if (!row) throw new HttpError(404, 'not_found')

  const projectRole: ProjectRole | null = isProjectRole(row.projectRole) ? row.projectRole : null
  const access: ProjectAccess = { orgRole: scope.orgRole, projectRole }
  if (!canViewProject(access)) throw new HttpError(404, 'not_found')
  return { project: row.project, access }
}

/** Same, for a change: 403 unless the caller may edit, 409 once the project is closed. */
export async function loadEditableProject(db: Database, scope: Scope, projectId: string) {
  const loaded = await loadProject(db, scope, projectId)
  if (!canEditProject(loaded.access)) throw new HttpError(403, 'forbidden')
  if (isReadOnly(loaded.project.status)) throw new HttpError(409, 'project_closed')
  return loaded
}

/** Ids of the organization's members: only they can join one of its projects. */
export async function organizationMembers(db: Database, organizationId: string) {
  const rows = await db
    .select({ userId: schema.member.userId })
    .from(schema.member)
    .where(eq(schema.member.organizationId, organizationId))
  return new Set(rows.map((row) => row.userId))
}
