"use server";

import { invalidate } from "@/lib/cache";
import { NotFoundError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import { logError, logInfo } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { ADMIN_LEVEL_ROLES, requireProfileRole } from "@/lib/queries";
import { cleanupProfileForeignKeys } from "@/lib/queries/profile-cleanup";
import { createServiceClient } from "@/lib/supabase/server";

// ── Types ──────────────────────────────────────────────

export interface DuplicateGroup {
  confidence: "high";
  profiles: [AccountProfile, AccountProfile];
}

export interface AccountProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: string;
  provider: string | null;
  lastSignIn: string | null;
  createdAt: string;
  applicationCount: number;
  campYearCount: number;
}

export type NeedsAttentionReason = "admin_registered" | "member_registered" | "default_name_signed_in";

const REASON_LABELS: Record<NeedsAttentionReason, string> = {
  admin_registered: "Admin with registered status — cannot access dashboard",
  member_registered: "Member with registered status — needs promotion",
  default_name_signed_in: "Signed in but name never updated from default",
};

export interface NeedsAttentionProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: string;
  provider: string | null;
  lastSignIn: string | null;
  createdAt: string;
  reason: NeedsAttentionReason;
  reasonLabel: string;
}

export interface OrphanProfile {
  id: string;
  email: string;
  provider: string | null;
  createdAt: string;
}

// ── Helpers ────────────────────────────────────────────

type ServiceClient = ReturnType<typeof createServiceClient>;

async function verifyAdmin(supabase: ServiceClient, userId: string): Promise<void> {
  await requireProfileRole(supabase, userId, ADMIN_LEVEL_ROLES);
}

async function buildAuthMap(
  supabase: ServiceClient,
  profileIds: string[],
): Promise<Map<string, { provider: string | null; lastSignIn: string | null }>> {
  if (profileIds.length === 0) return new Map();

  const { data: authData, error } = await supabase.rpc("get_auth_metadata", { user_ids: profileIds });
  if (error) {
    logError(error, { action: "buildAuthMap" });
    throw new Error("Failed to load auth metadata");
  }

  const map = new Map<string, { provider: string | null; lastSignIn: string | null }>();
  for (const a of authData ?? []) {
    map.set(a.id, { provider: a.provider, lastSignIn: a.last_sign_in_at });
  }
  return map;
}

function buildCountMap(rows: { user_id: string }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.user_id, (map.get(r.user_id) ?? 0) + 1);
  }
  return map;
}

function toAccountProfile(
  p: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    role: string | null;
    status: string | null;
    created_at: string | null;
  },
  authMap: Map<string, { provider: string | null; lastSignIn: string | null }>,
  appCountMap: Map<string, number>,
  campYearCountMap: Map<string, number>,
): AccountProfile {
  const auth = authMap.get(p.id);
  return {
    id: p.id,
    firstName: p.first_name ?? "",
    lastName: p.last_name ?? "",
    email: p.email ?? "",
    role: p.role ?? "",
    status: p.status ?? "",
    provider: auth?.provider ?? null,
    lastSignIn: auth?.lastSignIn ?? null,
    createdAt: p.created_at ?? "",
    applicationCount: appCountMap.get(p.id) ?? 0,
    campYearCount: campYearCountMap.get(p.id) ?? 0,
  };
}

// ── Detect Duplicates ──────────────────────────────────

export async function detectDuplicates() {
  if (globalBackend() === "playaos") return (await (await requirePlayaosAdmin()).accounts.page()).duplicates;
  const user = await requireAuth();
  const supabase = createServiceClient();
  await verifyAdmin(supabase, user.id);

  // Get dismissed pairs
  const { data: dismissed, error: dismissedError } = await supabase
    .from("dismissed_duplicates")
    .select("profile_id_a, profile_id_b");
  if (dismissedError) {
    logError(dismissedError, { action: "detectDuplicates", extra: { step: "dismissed" } });
    throw new Error("Failed to load dismissed duplicates");
  }
  const dismissedSet = new Set((dismissed ?? []).map((d) => [d.profile_id_a, d.profile_id_b].sort().join(":")));

  // Find profiles with matching first+last name (high confidence)
  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, email, role, status, created_at")
    .neq("is_test_account", true)
    .order("created_at", { ascending: true });
  if (profilesError) {
    logError(profilesError, { action: "detectDuplicates", extra: { step: "profiles" } });
    throw new Error("Failed to load profiles");
  }

  if (!profiles || profiles.length === 0) return [];

  const profileIds = profiles.map((p) => p.id);

  // Fetch auth metadata and related data counts in parallel
  const [authMap, appCounts, campYearCounts] = await Promise.all([
    buildAuthMap(supabase, profileIds),
    supabase.from("applications").select("user_id").in("user_id", profileIds),
    supabase.from("member_camp_years").select("user_id").in("user_id", profileIds),
  ]);

  if (appCounts.error) {
    logError(appCounts.error, { action: "detectDuplicates", extra: { step: "appCounts" } });
    throw new Error("Failed to load application counts");
  }
  if (campYearCounts.error) {
    logError(campYearCounts.error, { action: "detectDuplicates", extra: { step: "campYearCounts" } });
    throw new Error("Failed to load camp year counts");
  }

  const appCountMap = buildCountMap(appCounts.data ?? []);
  const campYearCountMap = buildCountMap(campYearCounts.data ?? []);

  // Group by normalized name
  const nameGroups = new Map<string, typeof profiles>();
  for (const p of profiles) {
    const key = `${(p.first_name ?? "").toLowerCase().trim()}:${(p.last_name ?? "").toLowerCase().trim()}`;
    if (!key || key === ":") continue;
    if (key === "new:user") continue; // Skip orphans — handled in Orphans tab
    const group = nameGroups.get(key) ?? [];
    group.push(p);
    nameGroups.set(key, group);
  }

  const duplicates: DuplicateGroup[] = [];

  for (const [, group] of nameGroups) {
    if (group.length < 2) continue;

    // Emit pairwise groups so downstream code (dismiss/merge) can assume exactly 2 profiles
    for (let i = 0; i < group.length - 1; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];

        const pairKey = [a.id, b.id].sort().join(":");
        if (dismissedSet.has(pairKey)) continue;

        duplicates.push({
          confidence: "high",
          profiles: [
            toAccountProfile(a, authMap, appCountMap, campYearCountMap),
            toAccountProfile(b, authMap, appCountMap, campYearCountMap),
          ],
        });
      }
    }
  }

  return duplicates;
}

// ── Needs Attention ────────────────────────────────────

export async function getNeedsAttention() {
  if (globalBackend() === "playaos") return (await (await requirePlayaosAdmin()).accounts.page()).needsAttention;
  const user = await requireAuth();
  const supabase = createServiceClient();
  await verifyAdmin(supabase, user.id);

  // Fetch all registered profiles, then filter for:
  // - admin/member with registered status (stuck in wrong state)
  // - "New User" name + has signed in (never updated profile)
  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, email, role, status, created_at")
    .neq("is_test_account", true)
    .eq("status", "registered")
    .order("created_at", { ascending: false });
  if (profilesError) {
    logError(profilesError, { action: "getNeedsAttention", extra: { step: "profiles" } });
    throw new Error("Failed to load profiles");
  }

  if (!profiles || profiles.length === 0) return [];

  const profileIds = profiles.map((p) => p.id);
  const authMap = await buildAuthMap(supabase, profileIds);

  const results: NeedsAttentionProfile[] = [];
  for (const p of profiles) {
    const auth = authMap.get(p.id);
    const isNewUser = p.first_name === "New" && p.last_name === "User";
    const hasSignedIn = !!auth?.lastSignIn;

    let reason: NeedsAttentionReason | null = null;
    if (p.role === "admin" && p.status === "registered") {
      reason = "admin_registered";
    } else if (p.role === "member" && p.status === "registered") {
      reason = "member_registered";
    } else if (isNewUser && hasSignedIn) {
      reason = "default_name_signed_in";
    } else {
      continue;
    }

    results.push({
      id: p.id,
      firstName: p.first_name ?? "",
      lastName: p.last_name ?? "",
      email: p.email ?? "",
      role: p.role ?? "",
      status: p.status ?? "",
      provider: auth?.provider ?? null,
      lastSignIn: auth?.lastSignIn ?? null,
      createdAt: p.created_at ?? "",
      reason,
      reasonLabel: REASON_LABELS[reason],
    });
  }

  return results;
}

// ── Orphans ────────────────────────────────────────────

export async function getOrphans() {
  if (globalBackend() === "playaos") return (await (await requirePlayaosAdmin()).accounts.page()).orphans;
  const user = await requireAuth();
  const supabase = createServiceClient();
  await verifyAdmin(supabase, user.id);

  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("id, email, created_at")
    .eq("first_name", "New")
    .eq("last_name", "User")
    .neq("is_test_account", true)
    .order("created_at", { ascending: false });
  if (profilesError) {
    logError(profilesError, { action: "getOrphans", extra: { step: "profiles" } });
    throw new Error("Failed to load profiles");
  }

  if (!profiles || profiles.length === 0) return [];

  const profileIds = profiles.map((p) => p.id);
  const authMap = await buildAuthMap(supabase, profileIds);

  // Only include profiles that have never signed in
  return profiles
    .filter((p) => !authMap.get(p.id)?.lastSignIn)
    .map((p) => ({
      id: p.id,
      email: p.email ?? "",
      provider: authMap.get(p.id)?.provider ?? null,
      createdAt: p.created_at ?? "",
    }));
}

// ── Promote to Active ──────────────────────────────────

export async function promoteToActive(profileIds: string[]) {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        await (await requirePlayaosAdmin()).accounts.operate({ action: "promote", profileIds });
        invalidate.adminProfiles();
        invalidate.adminAccounts();
        invalidate.adminApplications();
        return;
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await verifyAdmin(supabase, user.id);

      const currentYear = new Date().getFullYear();
      const skipped: string[] = [];

      for (const profileId of profileIds) {
        const { data: p, error: profileError } = await supabase
          .from("profiles")
          .select("id, role, status, email, first_name, last_name")
          .eq("id", profileId)
          .single();
        if (profileError || !p) {
          logError(profileError ?? new Error("Profile not found"), {
            action: "promoteToActive",
            extra: { profileId },
          });
          skipped.push(profileId);
          continue;
        }

        // Ensure an approved application exists BEFORE updating the profile —
        // the DB trigger check_application_profile_sync fires on profile status
        // change and validates (application_status, profile_status) pairs.
        // We need (approved, active), so upsert to handle all cases:
        // - No application for current year → insert as approved
        // - Application exists in any status → update to approved
        const applicationResult = await supabase
          .from("applications")
          .upsert({ user_id: profileId, year: currentYear, status: "approved" } as never, {
            onConflict: "user_id,year",
          });
        unwrapMutation(applicationResult);

        // Update status to active, upgrade role if applicant
        if (p.role === "applicant") {
          const profileResult = await supabase
            .from("profiles")
            .update({ status: "active", role: "member" })
            .eq("id", profileId);
          unwrapMutation(profileResult);
        } else {
          const profileResult = await supabase.from("profiles").update({ status: "active" }).eq("id", profileId);
          unwrapMutation(profileResult);
        }

        // Upsert camp year record
        const campYearResult = await supabase
          .from("member_camp_years")
          .upsert({ user_id: profileId, year: currentYear }, { onConflict: "user_id,year" });
        unwrapMutation(campYearResult);

        logInfo(`Admin ${user.id} promoted profile ${profileId} to active`, {
          action: "promoteToActive",
        });
      }

      if (skipped.length > 0) {
        logInfo(`promoteToActive skipped ${skipped.length} profiles: ${skipped.join(", ")}`, {
          action: "promoteToActive",
        });
      }

      invalidate.adminProfiles();
      invalidate.adminAccounts();
      invalidate.adminApplications();
    },
    { action: "promoteToActive" },
  );
}

// ── Dismiss Duplicate ──────────────────────────────────

export async function dismissDuplicate(profileIdA: string, profileIdB: string) {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        await (await requirePlayaosAdmin()).accounts.operate({ action: "dismiss", profileIdA, profileIdB });
        invalidate.adminProfiles();
        invalidate.adminAccounts();
        invalidate.adminApplications();
        return;
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await verifyAdmin(supabase, user.id);

      const [idA, idB] = [profileIdA, profileIdB].sort();

      const result = await supabase.from("dismissed_duplicates").insert({
        profile_id_a: idA,
        profile_id_b: idB,
        dismissed_by: user.id,
      });
      unwrapMutation(result);

      invalidate.adminAccounts();
    },
    { action: "dismissDuplicate" },
  );
}

// ── Delete Profile ─────────────────────────────────────

export async function deleteProfiles(profileIds: string[]) {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        await (await requirePlayaosAdmin()).accounts.operate({ action: "delete", profileIds });
        invalidate.adminProfiles();
        invalidate.adminAccounts();
        invalidate.adminApplications();
        return;
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await verifyAdmin(supabase, user.id);

      await cleanupProfileForeignKeys(supabase, profileIds, "deleteProfiles");

      // Delete auth users sequentially (each cascades to profiles row)
      for (const profileId of profileIds) {
        const { error } = await supabase.auth.admin.deleteUser(profileId);
        if (error) {
          logError(error, { action: "deleteProfiles", extra: { profileId } });
          throw error;
        }
        logInfo(`Admin ${user.id} deleted profile ${profileId}`, { action: "deleteProfiles" });
      }

      invalidate.adminProfiles();
      invalidate.adminAccounts();
    },
    { action: "deleteProfiles" },
  );
}

// ── Merge Accounts ─────────────────────────────────────

export async function mergeAccounts(primaryId: string, duplicateId: string) {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        await (await requirePlayaosAdmin()).accounts.operate({ action: "merge", primaryId, duplicateId });
        invalidate.adminProfiles();
        invalidate.adminAccounts();
        invalidate.adminApplications();
        return;
      }

      if (primaryId === duplicateId) {
        throw new ValidationError("Cannot merge an account into itself");
      }

      const user = await requireAuth();
      const supabase = createServiceClient();
      await verifyAdmin(supabase, user.id);

      // 1. Get both users
      const { data: primaryUser } = await supabase.auth.admin.getUserById(primaryId);
      const { data: duplicateUser } = await supabase.auth.admin.getUserById(duplicateId);
      if (!primaryUser?.user || !duplicateUser?.user) {
        throw new NotFoundError("User", !primaryUser?.user ? primaryId : duplicateId);
      }

      const duplicateEmail = duplicateUser.user.email ?? "";
      const duplicateProvider = duplicateUser.user.app_metadata?.provider ?? "email";

      // 2. Transfer OAuth identities from duplicate to primary via SQL
      // Note: this transfers OAuth provider identities only. Magic-link/email
      // sign-in is tied to auth.users.email which is not changed.
      const { error: transferError } = await supabase.rpc("transfer_auth_identities", {
        source_user_id: duplicateId,
        target_user_id: primaryId,
      });
      if (transferError) {
        logError(transferError, { action: "mergeAccounts.transferIdentities" });
        throw new Error(`Failed to transfer identities: ${transferError.message}`);
      }

      // 3. Delete duplicate's draft applications
      const deleteAppsResult = await supabase
        .from("applications")
        .delete()
        .eq("user_id", duplicateId)
        .eq("status", "draft");
      unwrapMutation(deleteAppsResult);

      // 4. Delete duplicate auth user (cascades to profile)
      const { error: deleteError } = await supabase.auth.admin.deleteUser(duplicateId);
      if (deleteError) {
        logError(deleteError, { action: "mergeAccounts.deleteUser" });
        throw new Error(`Failed to delete duplicate user: ${deleteError.message}`);
      }

      // 5. Log the merge (non-fatal — the merge itself already succeeded)
      const auditResult = await supabase.from("account_merge_logs").insert({
        primary_profile_id: primaryId,
        merged_profile_email: duplicateEmail,
        merged_auth_provider: duplicateProvider,
        merged_by: user.id,
        details: {
          duplicate_id: duplicateId,
          primary_email: primaryUser.user.email,
          identities_transferred: true,
        },
      });
      if (auditResult.error) {
        logError(auditResult.error, { action: "mergeAccounts.auditLog" });
        // Don't throw — merge already succeeded, losing audit log is not worth failing the UX
      }

      logInfo(`Admin ${user.id} merged ${duplicateId} into ${primaryId}`, {
        action: "mergeAccounts",
      });

      invalidate.adminProfiles();
      invalidate.adminAccounts();
      invalidate.adminApplications();
    },
    { action: "mergeAccounts" },
  );
}
