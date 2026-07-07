"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

/**
 * Deletes one or more orphan profiles. Restricted to true orphans: placeholder
 * "New User" name AND never signed in (supabaseUserId IS NULL). This prevents
 * accidental deletion of invited-but-not-yet-signed-in members who have real names.
 * Cascades to all FK children (applications, payments, etc.).
 */
export async function deleteProfiles(profileIds: string[]): Promise<{ deleted: number }> {
  if (profileIds.length === 0) return { deleted: 0 };

  const { orgId } = await requireAdminContext();

  const result = await dbAdmin
    .delete(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        inArray(profiles.id, profileIds),
        // Safety guards: only delete true orphans (placeholder name + never signed in)
        isNull(profiles.supabaseUserId),
        sql`lower(${profiles.firstName}) = 'new'`,
        sql`lower(${profiles.lastName}) = 'user'`,
      ),
    )
    .returning({ id: profiles.id });

  invalidate.adminProfiles();
  invalidate.adminAccounts();

  return { deleted: result.length };
}
