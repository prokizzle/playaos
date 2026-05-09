"use server";

import { and, eq, inArray } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { dismissedDuplicates, profiles } from "@/lib/drizzle/schema/schema";
import { NotFoundError } from "@/lib/errors";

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
  const profileRows = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, [profileIdA, profileIdB])));

  if (profileRows.length < 2) {
    throw new NotFoundError("One or both profiles not found in this organization.");
  }

  // Store in canonical order so the unique constraint works regardless of call order
  const [canonA, canonB] = [profileIdA, profileIdB].sort((a, b) => a.localeCompare(b));

  // Use onConflictDoNothing to avoid check-then-insert race condition
  await db
    .insert(dismissedDuplicates)
    .values({
      orgId,
      profileIdA: canonA,
      profileIdB: canonB,
      dismissedBy: profileId,
    })
    .onConflictDoNothing();
}
