"use server";

import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { isAdminRole } from "@playa-os/portal-data/contracts";
import {
  checkPlanLimit,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
} from "@playa-os/portal-data/gates/plan-limits";
import { invalidate } from "@playa-os/portal-infra/cache";
import { EMAIL_REGEX, type ImportRow } from "@playa-os/portal-infra/csv/parse";
import { PlanLimitError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { buildSupabaseUserMetadata, isDuplicateSupabaseUserError } from "@playa-os/portal-infra/supabase/admin";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray } from "drizzle-orm";

import { enqueueInviteEmail } from "@/lib/members/invite-email";

interface SupabaseUserLookupCache {
  usersByEmail: Map<string, string | null>;
  nextPage: number;
  fetchedAllUsers: boolean;
}

async function findSupabaseUserIdByEmail(
  supabase: ReturnType<typeof createServiceClient>,
  email: string,
  cache: SupabaseUserLookupCache,
): Promise<string | null> {
  const normalizedEmail = email.toLowerCase();
  if (cache.usersByEmail.has(normalizedEmail)) return cache.usersByEmail.get(normalizedEmail) ?? null;

  const perPage = 1000;

  while (!cache.fetchedAllUsers) {
    const { data, error } = await supabase.auth.admin.listUsers({ page: cache.nextPage, perPage });
    if (error) throw error;

    cache.nextPage++;

    for (const user of data.users) {
      if (user.email) cache.usersByEmail.set(user.email.toLowerCase(), user.id ?? null);
    }

    const user = data.users.find((candidate) => candidate.email?.toLowerCase() === normalizedEmail);
    if (user?.id) {
      cache.usersByEmail.set(normalizedEmail, user.id);
      if (data.users.length < perPage) {
        cache.fetchedAllUsers = true;
      }
      return user.id;
    }
    if (data.users.length < perPage) {
      cache.fetchedAllUsers = true;
    }
  }

  cache.usersByEmail.set(normalizedEmail, null);
  return null;
}

export async function validateImportEmails(emails: string[]): Promise<{ duplicates: string[] } | { error: string }> {
  const { orgId } = await requireAdminContext();
  try {
    const existing = await db.query.profiles.findMany({
      where: and(eq(profiles.orgId, orgId), inArray(profiles.email, emails)),
      columns: { email: true },
    });

    const duplicates = existing.map((row) => row.email);
    return { duplicates };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export async function bulkCreateUsers(
  rows: ImportRow[],
): Promise<{ created: number; failed: number; errors: string[] } | { error: string }> {
  const { orgId } = await requireAdminContext();

  const supabase = createServiceClient();
  const authUserLookup: SupabaseUserLookupCache = {
    usersByEmail: new Map<string, string | null>(),
    nextPage: 1,
    fetchedAllUsers: false,
  };

  let created = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const row of rows) {
    // Use first_name/last_name from CSV when available; fall back to splitting combined name
    const firstName = row.first_name ?? (row.name ?? "").trim().split(/\s+/)[0] ?? "";
    const lastName = row.last_name ?? (row.name ?? "").trim().split(/\s+/).slice(1).join(" ");

    // Gate per-row before any external auth writes: a cap-rejected row must never
    // create an orphaned Supabase user. Re-checking after each successful insert
    // lets a 50-row import stop partway through cleanly rather than
    // all-or-nothing precounting (which is also racy under concurrent imports).
    // On exceed: log + skip the row, don't abort the whole batch.
    if (statusCountsAgainstMemberCap(row.status)) {
      try {
        await checkPlanLimit(orgId, "members");
      } catch (err) {
        if (err instanceof PlanLimitError) {
          failed++;
          errors.push(`${row.email}: plan member cap reached (${err.message})`);
          continue;
        }
        throw err;
      }
    }

    // Admins/super_admins consume a separate plan cap — gate it here too, mirroring
    // inviteUser. Without this, a CSV with role=admin bypasses the admin cap entirely.
    if (isAdminRole(row.role) && statusCountsAgainstAdminCap(row.status)) {
      try {
        await checkPlanLimit(orgId, "admins");
      } catch (err) {
        if (err instanceof PlanLimitError) {
          failed++;
          errors.push(`${row.email}: plan admin cap reached (${err.message})`);
          continue;
        }
        throw err;
      }
    }

    let supabaseUserId: string;
    let wasNewlyCreated = false;
    try {
      const { data, error } = await supabase.auth.admin.createUser({
        email: row.email,
        email_confirm: true,
        user_metadata: buildSupabaseUserMetadata(firstName, lastName),
      });
      if (error) {
        if (!isDuplicateSupabaseUserError(error)) throw error;
        const existingUserId = await findSupabaseUserIdByEmail(supabase, row.email, authUserLookup);
        if (!existingUserId) throw error;
        supabaseUserId = existingUserId;
      } else {
        if (!data.user?.id) throw new Error("Failed to create user");
        supabaseUserId = data.user.id;
        wasNewlyCreated = true;
      }
    } catch (err: unknown) {
      failed++;
      errors.push(`${row.email}: ${(err as Error).message ?? "unknown error"}`);
      continue;
    }

    // Create/upsert the profile in DB
    const profileId = crypto.randomUUID();
    try {
      const [inserted] = await db
        .insert(profiles)
        .values({
          id: profileId,
          supabaseUserId,
          email: row.email,
          firstName,
          lastName,
          phone: row.phone ?? null,
          playaName: row.playa_name ?? null,
          role: row.role,
          status: row.status,
          orgId,
          referralCode: crypto.randomUUID().slice(0, 8),
        })
        .onConflictDoNothing()
        .returning({ id: profiles.id });

      if (inserted) {
        created++;
      } else {
        // Profile already exists (silent conflict skip) — clean up any newly created Supabase user
        if (wasNewlyCreated) {
          try {
            const { error } = await supabase.auth.admin.deleteUser(supabaseUserId);
            if (error) throw error;
          } catch (deleteErr) {
            logError(deleteErr, {
              action: "bulkCreateUsers.rollbackSupabaseUser",
              extra: { email: row.email, supabaseUserId },
            });
          }
        }
        failed++;
        errors.push(`${row.email}: profile already exists`);
      }
    } catch (insertError) {
      logError(insertError, {
        action: "bulkCreateUsers.insertProfile",
        extra: { email: row.email },
      });
      // Roll back the Supabase user only if we created it in this run
      if (wasNewlyCreated) {
        try {
          const { error } = await supabase.auth.admin.deleteUser(supabaseUserId);
          if (error) throw error;
        } catch (deleteErr) {
          logError(deleteErr, {
            action: "bulkCreateUsers.rollbackSupabaseUser",
            extra: { email: row.email, supabaseUserId },
          });
        }
      }
      failed++;
      errors.push(`${row.email}: profile creation failed`);
    }
  }

  invalidate.adminProfiles();

  return { created, failed, errors };
}

/** Broadcasts and bulk welcome emails are handled by a third-party service. */
export async function sendWelcomeBroadcast(
  _rows: ImportRow[],
): Promise<{ success: true; broadcastId: string } | { error: string }> {
  return { error: "Broadcasts and bulk email are handled by a third-party service." };
}

function isInviteListEmail(email: string | null | undefined): email is string {
  if (!email) return false;
  return EMAIL_REGEX.test(email);
}

export async function sendInviteToMember(userId: string): Promise<{ success: boolean; error?: string }> {
  const { orgId, orgSlug } = await requireAdminContext();

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    columns: { id: true, name: true, email: true, invitedAt: true },
  });

  if (!profile) return { success: false, error: "Profile not found" };
  if (profile.invitedAt) return { success: false, error: "Member has already been invited" };
  if (!isInviteListEmail(profile.email)) return { success: false, error: "Member does not have a valid email address" };

  try {
    await enqueueInviteEmail(db, {
      orgId,
      profileId: profile.id,
      email: profile.email,
      name: profile.name,
      origin: orgOrigin(orgSlug),
    });
  } catch (err) {
    logError(err, { action: "sendInviteToMember.enqueue" });
    return { success: false, error: "Failed to send invite email. Please try again." };
  }

  return { success: true };
}

export async function resendInviteToMember(userId: string): Promise<{ success: boolean; error?: string }> {
  const { orgId, orgSlug } = await requireAdminContext();

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    columns: { id: true, name: true, email: true, invitedAt: true },
  });

  if (!profile) return { success: false, error: "Profile not found" };
  if (!profile.invitedAt) return { success: false, error: "Member hasn't been invited yet — send invite first" };
  if (!isInviteListEmail(profile.email)) return { success: false, error: "Member does not have a valid email address" };

  try {
    // Don't update invitedAt on resend — preserve original invite timestamp
    await enqueueInviteEmail(db, {
      orgId,
      profileId: profile.id,
      email: profile.email,
      name: profile.name,
      origin: orgOrigin(orgSlug),
      updateInvitedAt: false,
    });
  } catch (err) {
    logError(err, { action: "resendInviteToMember.enqueue" });
    return { success: false, error: "Failed to resend invite email. Please try again." };
  }

  return { success: true };
}
