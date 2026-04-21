"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache/invalidate";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

/**
 * Deletes one or more orphan profiles. Restricted to true orphans: placeholder
 * "New User" name AND never signed in (clerkUserId IS NULL). This prevents
 * accidental deletion of invited-but-not-yet-signed-in members who have real names.
 * Cascades to all FK children (applications, payments, etc.).
 */
export async function deleteProfiles(profileIds: string[]): Promise<{ deleted: number }> {
  if (profileIds.length === 0) return { deleted: 0 };

  const { orgId } = await requireAdminContext();

  const result = await db
    .delete(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        inArray(profiles.id, profileIds),
        // Safety guards: only delete true orphans (placeholder name + never signed in)
        isNull(profiles.clerkUserId),
        sql`lower(${profiles.firstName}) = 'new'`,
        sql`lower(${profiles.lastName}) = 'user'`,
      ),
    )
    .returning({ id: profiles.id });

  invalidate.adminProfiles();
  invalidate.adminAccounts();

  return { deleted: result.length };
}
