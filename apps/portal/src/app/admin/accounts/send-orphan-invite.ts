"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq, isNull, sql } from "drizzle-orm";

/**
 * Marks an orphan placeholder profile as invited.
 *
 * Invite delivery is handled outside this action, matching the existing member
 * invite flow. Safety guards keep this limited to true "New User" placeholders
 * that have never signed in.
 */
export async function sendOrphanInvite(profileId: string): Promise<{ invited: true }> {
  const { orgId } = await requireAdminContext();
  const orphanProfile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, invitedAt: true },
    where: and(
      eq(profiles.id, profileId),
      eq(profiles.orgId, orgId),
      isNull(profiles.supabaseUserId),
      sql`lower(${profiles.firstName}) = 'new'`,
      sql`lower(${profiles.lastName}) = 'user'`,
    ),
  });

  if (!orphanProfile) {
    throw new NotFoundError("Orphan profile", profileId);
  }
  if (orphanProfile.invitedAt) {
    throw new ValidationError("Orphan profile has already been invited.");
  }

  const [profile] = await dbAdmin
    .update(profiles)
    .set({ invitedAt: new Date().toISOString() })
    .where(
      and(
        eq(profiles.id, profileId),
        eq(profiles.orgId, orgId),
        isNull(profiles.supabaseUserId),
        isNull(profiles.invitedAt),
        sql`lower(${profiles.firstName}) = 'new'`,
        sql`lower(${profiles.lastName}) = 'user'`,
      ),
    )
    .returning({ id: profiles.id, invitedAt: profiles.invitedAt });

  if (!profile) {
    throw new ValidationError("Unable to mark orphan profile as invited.");
  }
  if (!profile.invitedAt) {
    throw new ValidationError("Unable to mark orphan profile as invited.");
  }

  invalidate.adminProfiles();
  invalidate.adminAccounts();

  return { invited: true };
}
