import { DEFAULT_VALIDATION_SETTINGS, type ValidationSettings } from '@repo/core'
import { schema, type Database } from '@repo/db'
import { eq } from 'drizzle-orm'

/** The organization's validation rules; the defaults until an admin sets them. */
export async function validationSettings(
  db: Database,
  organizationId: string,
): Promise<ValidationSettings> {
  const [row] = await db
    .select({ launchApproval: schema.organizationSettings.launchApproval })
    .from(schema.organizationSettings)
    .where(eq(schema.organizationSettings.organizationId, organizationId))
    .limit(1)
  return row ?? DEFAULT_VALIDATION_SETTINGS
}
