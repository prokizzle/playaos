"use server";

import { dbAdmin } from "@playa-os/db/client";
import { dismissedDuplicates, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { NotFoundError } from "@playa-os/portal-infra/errors";
import { and, eq, inArray } from "drizzle-orm";

/**
 * Records a dismissed duplicate pair so it no longer appears in the Duplicates tab.
 * Idempotent — silently succeeds if the pair is already dismissed.
 * Stores the pair in canonical (lower UUID) order to match the unique constraint.
 */
export async function dismissDuplicate(profileIdA: string, profileIdB: string): Promise<void> {
  const { orgId, profileId } = await requireAdminContext();

  if (profileIdA === profileIdB) {
    throw new Error("Cannot dismiss a profile as a duplicate of itself.");
  }

  // Validate both profiles belong to this org
  const profileRows = await dbAdmin
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, [profileIdA, profileIdB])));

  if (profileRows.length < 2) {
    throw new NotFoundError("Profile", `${profileIdA}, ${profileIdB}`);
  }

  // Store in canonical order so the unique constraint works regardless of call order
  const [canonA, canonB] = [profileIdA, profileIdB].sort((a, b) => a.localeCompare(b));

  // Use onConflictDoNothing to avoid check-then-insert race condition
  await dbAdmin
    .insert(dismissedDuplicates)
    .values({
      orgId,
      profileIdA: canonA,
      profileIdB: canonB,
      dismissedBy: profileId,
    })
    .onConflictDoNothing();
}
