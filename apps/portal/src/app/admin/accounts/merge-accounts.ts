"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { db } from "@playa-os/db/client";
import { accountMergeLogs, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

export interface MergeResult {
  clerkTransferred: boolean;
  primaryProfileId: string;
  mergedProfileEmail: string;
}

/**
 * Merges a duplicate profile into a primary profile:
 * 1. If duplicate has Clerk auth but primary does not, reassigns clerkUserId to primary (DB only)
 * 2. Deletes the duplicate profile row in a transaction (cascades all FK children)
 * 3. Logs the merge to account_merge_logs
 * 4. Deletes the duplicate Clerk user AFTER the DB transaction (if primary already had Clerk auth)
 * 5. Invalidates admin caches
 *
 * Note: When both profiles have Clerk users, the duplicate Clerk account is deleted but sign-in
 * methods are not transferred (Clerk has no merge API). The admin should advise the user to
 * re-link any needed sign-in methods.
 */
export async function mergeAccounts(primaryProfileId: string, duplicateProfileId: string): Promise<MergeResult> {
  const { orgId, profileId: mergedById } = await requireAdminContext();

  if (primaryProfileId === duplicateProfileId) throw new Error("Cannot merge a profile with itself");

  // Fetch both profiles scoped to the caller's org to prevent cross-tenant merges
  const [primaryProfile, duplicateProfile] = await Promise.all([
    db.query.profiles.findFirst({ where: and(eq(profiles.id, primaryProfileId), eq(profiles.orgId, orgId)) }),
    db.query.profiles.findFirst({ where: and(eq(profiles.id, duplicateProfileId), eq(profiles.orgId, orgId)) }),
  ]);

  if (!primaryProfile) throw new Error("Primary profile not found");
  if (!duplicateProfile) throw new Error("Duplicate profile not found");

  // If duplicate has Clerk auth but primary doesn't, we reassign clerkUserId so the
  // primary inherits the sign-in — we must NOT delete that Clerk user afterward.
  const reassignClerk = !primaryProfile.clerkUserId && Boolean(duplicateProfile.clerkUserId);

  // All DB writes are atomic: if audit log insert fails, the delete is rolled back.
  // When reassigning clerkUserId, we must clear the duplicate's value first to avoid
  // violating the unique constraint on (clerk_user_id, org_id) while both rows exist.
  await db.transaction(async (tx) => {
    if (reassignClerk) {
      await tx
        .update(profiles)
        .set({ clerkUserId: null })
        .where(and(eq(profiles.id, duplicateProfileId), eq(profiles.orgId, orgId)));
      await tx
        .update(profiles)
        .set({ clerkUserId: duplicateProfile.clerkUserId })
        .where(and(eq(profiles.id, primaryProfileId), eq(profiles.orgId, orgId)));
    }

    await tx.delete(profiles).where(and(eq(profiles.id, duplicateProfileId), eq(profiles.orgId, orgId)));

    await tx.insert(accountMergeLogs).values({
      orgId,
      primaryProfileId,
      mergedProfileEmail: duplicateProfile.email,
      mergedAuthProvider: duplicateProfile.clerkUserId ? "clerk" : null,
      mergedBy: mergedById,
      details: {
        duplicateProfileId,
        duplicateFirstName: duplicateProfile.firstName,
        duplicateLastName: duplicateProfile.lastName,
        reassignClerk,
      },
    });
  });

  // Delete the duplicate Clerk user AFTER the DB transaction commits.
  // Skip if we reassigned that clerkUserId to the primary — that Clerk user is now the primary's.
  if (duplicateProfile.clerkUserId && !reassignClerk) {
    try {
      const clerk = await clerkClient();
      await clerk.users.deleteUser(duplicateProfile.clerkUserId);
    } catch (err) {
      invalidate.adminProfiles();
      invalidate.adminAccounts();
      logError(err, { action: "mergeAccounts.clerkDelete", extra: { clerkUserId: duplicateProfile.clerkUserId } });
      throw new Error(
        "The profile merge completed, but deleting the duplicate Clerk account failed. Please retry or contact support.",
      );
    }
  }

  invalidate.adminProfiles();
  invalidate.adminAccounts();

  return {
    clerkTransferred: reassignClerk,
    primaryProfileId,
    mergedProfileEmail: duplicateProfile.email,
  };
}
