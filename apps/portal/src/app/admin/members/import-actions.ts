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
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { getAppUrl } from "@/lib/app-url";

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

const INVITABLE_STATUSES = ["active", "approved", "registered"];

function isInviteListEmail(email: string | null | undefined): email is string {
  if (!email) return false;
  return EMAIL_REGEX.test(email);
}

function sanitizeInviteListName(row: {
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): string {
  const parts = [row.firstName, row.lastName].filter((value): value is string => Boolean(value?.trim()));
  const assembled = parts.join(" ").trim();
  let base = assembled || row.name?.trim() || "Unknown";

  base = Array.from(base.normalize("NFKC"))
    .filter((ch) => {
      const codePoint = ch.codePointAt(0) ?? 0;
      return (
        codePoint >= 0x20 && codePoint !== 0x7f && codePoint !== 0xfffd && (codePoint < 0xd800 || codePoint > 0xdfff)
      );
    })
    .join("")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!base) return "Unknown";
  return base.length > 200 ? `${base.slice(0, 197)}...` : base;
}

export async function getUninvitedCount(): Promise<number> {
  const { orgId } = await requireAdminContext();
  return countUninvitedMembers(orgId);
}

export async function getInviteBannerData(): Promise<{ count: number; storageScope: string }> {
  const { orgId, profileId } = await requireAdminContext();
  return { count: await countUninvitedMembers(orgId), storageScope: `${orgId}:${profileId}` };
}

async function countUninvitedMembers(orgId: string): Promise<number> {
  try {
    const result = await db.query.profiles.findMany({
      where: and(eq(profiles.orgId, orgId), isNull(profiles.invitedAt), inArray(profiles.status, INVITABLE_STATUSES)),
      columns: { id: true, email: true },
    });

    return result.filter((row) => isInviteListEmail(row.email)).length;
  } catch (error) {
    logError(error, { action: "countUninvitedMembers" });
    return 0;
  }
}

export async function getUninvitedMembers(): Promise<{ id: string; name: string; email: string }[]> {
  const { orgId } = await requireAdminContext();

  try {
    const data = await db.query.profiles.findMany({
      where: and(eq(profiles.orgId, orgId), isNull(profiles.invitedAt), inArray(profiles.status, INVITABLE_STATUSES)),
      columns: { id: true, name: true, firstName: true, lastName: true, email: true },
      orderBy: [profiles.name],
    });

    return data
      .filter((row) => isInviteListEmail(row.email))
      .map((row) => ({
        id: row.id,
        name: sanitizeInviteListName(row),
        email: row.email,
      }));
  } catch (error) {
    logError(error, { action: "getUninvitedMembers" });
    return [];
  }
}

export async function sendInviteBroadcast(): Promise<{ sent: number; failed: number; error?: string }> {
  const { orgId } = await requireAdminContext();

  try {
    const members = await db.query.profiles.findMany({
      where: and(eq(profiles.orgId, orgId), isNull(profiles.invitedAt), inArray(profiles.status, INVITABLE_STATUSES)),
      columns: { id: true, name: true, email: true },
    });

    if (members.length === 0) return { sent: 0, failed: 0, error: "No uninvited members found" };

    const validMembers = members.filter((member) => isInviteListEmail(member.email));

    if (validMembers.length === 0) {
      return { sent: 0, failed: 0, error: "No uninvited members with valid email addresses found" };
    }

    // Bulk email is handled by a third-party service; we only mark as invited.
    const ids = validMembers.map((m) => m.id);
    try {
      await db
        .update(profiles)
        .set({ invitedAt: new Date().toISOString() })
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, ids)));
    } catch (updateError) {
      logError(updateError, { action: "sendInviteBroadcast.updateInvitedAt" });
    }

    invalidate.adminProfiles();

    return { sent: validMembers.length, failed: 0 };
  } catch (error) {
    return { sent: 0, failed: 0, error: (error as Error).message };
  }
}

export async function sendInviteToMember(userId: string): Promise<{ success: boolean; error?: string }> {
  const { orgId } = await requireAdminContext();

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    columns: { id: true, name: true, email: true, invitedAt: true },
  });

  if (!profile) return { success: false, error: "Profile not found" };
  if (profile.invitedAt) return { success: false, error: "Member has already been invited" };
  if (!isInviteListEmail(profile.email)) return { success: false, error: "Member does not have a valid email address" };

  try {
    await markInvitedAndEnqueueEmail(orgId, profile.id, profile.email, profile.name);
  } catch (err) {
    logError(err, { action: "sendInviteToMember.enqueue" });
    return { success: false, error: "Failed to send invite email. Please try again." };
  }

  return { success: true };
}

export async function resendInviteToMember(userId: string): Promise<{ success: boolean; error?: string }> {
  const { orgId } = await requireAdminContext();

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    columns: { id: true, name: true, email: true, invitedAt: true },
  });

  if (!profile) return { success: false, error: "Profile not found" };
  if (!profile.invitedAt) return { success: false, error: "Member hasn't been invited yet — send invite first" };
  if (!isInviteListEmail(profile.email)) return { success: false, error: "Member does not have a valid email address" };

  try {
    // Don't update invitedAt on resend — preserve original invite timestamp
    await markInvitedAndEnqueueEmail(orgId, profile.id, profile.email, profile.name, { updateInvitedAt: false });
  } catch (err) {
    logError(err, { action: "resendInviteToMember.enqueue" });
    return { success: false, error: "Failed to resend invite email. Please try again." };
  }

  return { success: true };
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function markInvitedAndEnqueueEmail(
  orgId: string,
  profileId: string,
  email: string,
  name: string | null,
  opts?: { updateInvitedAt?: boolean },
): Promise<void> {
  // Generate a Supabase magic link for passwordless first-time sign-in
  let magicLink: string | null = null;
  try {
    const supabase = createServiceClient();
    const { data, error: linkError } = await supabase.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: { redirectTo: `${getAppUrl()}` },
    });
    if (linkError) throw linkError;
    magicLink = data.properties?.action_link ?? null;
  } catch (linkError) {
    logError(linkError, { action: "markInvited.generateMagicLink" });
  }

  try {
    // Enqueue welcome email via pgmq for the edge function to process
    const escapedName = escapeHtml(name ?? email.split("@")[0] ?? "there");
    const signInLink = magicLink ?? `${getAppUrl()}/login`;
    const escapedLink = escapeHtml(signInLink);
    await db.execute(
      sql`SELECT pgmq.send('playaos_email_queue', ${JSON.stringify({
        to: email,
        from: "noreply@playaos.app",
        subject: "Welcome to PlayaOS!",
        html:
          `<p>Hi ${escapedName},</p>` +
          `<p>Welcome to PlayaOS! Your camp admin has invited you to join the portal.</p>` +
          (magicLink
            ? `<p><a href="${escapedLink}">Click here to sign in</a> — this magic link will sign you in automatically, no password needed.</p>`
            : `<p><a href="${escapedLink}">Sign in here</a> to access the portal.</p>`) +
          `<p>If the button doesn't work, copy and paste this URL: ${signInLink}</p>`,
      })}::jsonb)`,
    );

    // Mark as invited only after enqueue succeeds (skip on resend)
    if (opts?.updateInvitedAt !== false) {
      await db
        .update(profiles)
        .set({ invitedAt: new Date().toISOString() })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    }
  } catch (queueError) {
    logError(queueError, { action: "markInvited.enqueueEmail" });
    throw new Error("Failed to send invite email");
  } finally {
    invalidate.adminProfiles();
  }
}
