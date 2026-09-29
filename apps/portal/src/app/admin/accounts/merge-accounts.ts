"use server";

import { dbAdmin } from "@playa-os/db/client";
import { accountMergeLogs, duesPayments, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, eq } from "drizzle-orm";

export interface MergeResult {
  authTransferred: boolean;
  primaryProfileId: string;
  mergedProfileEmail: string | null;
}

/**
 * Merges a duplicate profile into a primary profile:
 * 1. If duplicate has Supabase auth but primary does not, links that auth account to the primary profile (DB only)
 * 2. Deletes the duplicate profile row in a transaction (cascades all FK children)
 * 3. Logs the merge to account_merge_logs
 * 4. Deletes the duplicate Supabase user AFTER the DB transaction (if primary already had Supabase auth)
 * 5. Invalidates admin caches
 */
export async function mergeAccounts(primaryProfileId: string, duplicateProfileId: string): Promise<MergeResult> {
  const { orgId, profileId: mergedById } = await requireAdminContext();

  if (primaryProfileId === duplicateProfileId) throw new Error("Cannot merge a profile with itself");

  // Fetch both profiles scoped to the caller's org to prevent cross-tenant merges
  const [primaryProfile, duplicateProfile] = await Promise.all([
    dbAdmin.query.profiles.findFirst({ where: and(eq(profiles.id, primaryProfileId), eq(profiles.orgId, orgId)) }),
    dbAdmin.query.profiles.findFirst({ where: and(eq(profiles.id, duplicateProfileId), eq(profiles.orgId, orgId)) }),
  ]);

  if (!primaryProfile) throw new Error("Primary profile not found");
  if (!duplicateProfile) throw new Error("Duplicate profile not found");

  // If duplicate has Supabase auth but primary doesn't, the primary profile links
  // to that auth account. The Supabase Auth email/metadata remains unchanged.
  const reassignAuth = !primaryProfile.supabaseUserId && Boolean(duplicateProfile.supabaseUserId);

  // All DB writes are atomic: if audit log insert fails, the delete is rolled back.
  // When reassigning supabaseUserId, clear the duplicate first to avoid violating
  // the unique constraint on (supabase_user_id, org_id) while both rows exist.
  await dbAdmin.transaction(async (tx) => {
    if (reassignAuth) {
      await tx
        .update(profiles)
        .set({ supabaseUserId: null })
        .where(and(eq(profiles.id, duplicateProfileId), eq(profiles.orgId, orgId)));
      await tx
        .update(profiles)
        .set({ supabaseUserId: duplicateProfile.supabaseUserId })
        .where(and(eq(profiles.id, primaryProfileId), eq(profiles.orgId, orgId)));
    }

    // Reassign dues attribution before deleting the duplicate. `dues_payments.user_id`
    // is ON DELETE RESTRICT (PLA-1153): without this the merge is blocked, and the
    // old SET NULL silently orphaned the row and showed "Unknown" on the dues and
    // scholarships surfaces (WAFW-436). No unique constraint on (user_id, …) blocks
    // the move.
    await tx
      .update(duesPayments)
      .set({ userId: primaryProfileId })
      .where(and(eq(duesPayments.userId, duplicateProfileId), eq(duesPayments.orgId, orgId)));

    await tx.delete(profiles).where(and(eq(profiles.id, duplicateProfileId), eq(profiles.orgId, orgId)));

    await tx.insert(accountMergeLogs).values({
      orgId,
      primaryProfileId,
      mergedProfileEmail: duplicateProfile.email,
      mergedAuthProvider: duplicateProfile.supabaseUserId ? "supabase" : null,
      mergedBy: mergedById,
      details: {
        duplicateProfileId,
        duplicateFirstName: duplicateProfile.firstName,
        duplicateLastName: duplicateProfile.lastName,
        reassignAuth,
      },
    });
  });

  // Delete the duplicate Supabase user AFTER the DB transaction commits.
  // Skip if we reassigned that supabaseUserId to the primary.
  if (duplicateProfile.supabaseUserId && !reassignAuth) {
    try {
      const supabase = createServiceClient();
      const { error } = await supabase.auth.admin.deleteUser(duplicateProfile.supabaseUserId);
      if (error) throw error;
    } catch (err) {
      invalidate.adminProfiles();
      invalidate.adminAccounts();
      logError(err, {
        action: "mergeAccounts.supabaseDelete",
        extra: { supabaseUserId: duplicateProfile.supabaseUserId },
      });
      throw new Error(
        "The profile merge completed, but deleting the duplicate auth account failed. Please retry or contact support.",
      );
    }
  }

  invalidate.adminProfiles();
  invalidate.adminAccounts();

  return {
    authTransferred: reassignAuth,
    primaryProfileId,
    mergedProfileEmail: duplicateProfile.email,
  };
}
