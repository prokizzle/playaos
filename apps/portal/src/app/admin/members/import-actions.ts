"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { db } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { checkPlanLimit, statusCountsAgainstMemberCap } from "@playa-os/portal-data/gates/plan-limits";
import { invalidate } from "@playa-os/portal-infra/cache";
import { EMAIL_REGEX, type ImportRow } from "@playa-os/portal-infra/csv/parse";
import { PlanLimitError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNull } from "drizzle-orm";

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

  const clerk = await clerkClient();

  let created = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const row of rows) {
    // Use first_name/last_name from CSV when available; fall back to splitting combined name
    const firstName = row.first_name ?? (row.name ?? "").trim().split(/\s+/)[0] ?? "";
    const lastName = row.last_name ?? (row.name ?? "").trim().split(/\s+/).slice(1).join(" ");

    // Gate per-row before any Clerk writes: a cap-rejected row must never
    // create an orphaned Clerk user. Re-checking after each successful insert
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

    let clerkUserId: string;
    let wasNewlyCreated = false;
    try {
      const clerkUser = await clerk.users.createUser({
        emailAddress: [row.email],
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        skipPasswordRequirement: true,
      });
      clerkUserId = clerkUser.id;
      wasNewlyCreated = true;
    } catch (err: unknown) {
      const errObj = err as { errors?: { code: string; message: string }[] };
      const code = errObj?.errors?.[0]?.code;
      if (code === "form_identifier_exists") {
        // Look up the existing Clerk user
        try {
          const existing = await clerk.users.getUserList({ emailAddress: [row.email] });
          const existingUser = existing.data[0];
          if (existingUser) {
            clerkUserId = existingUser.id;
          } else {
            failed++;
            errors.push(`${row.email}: user exists in Clerk but could not be retrieved`);
            continue;
          }
        } catch (lookupErr) {
          failed++;
          errors.push(`${row.email}: ${(lookupErr as Error).message}`);
          continue;
        }
      } else {
        failed++;
        errors.push(`${row.email}: ${errObj?.errors?.[0]?.message ?? (err as Error).message ?? "unknown error"}`);
        continue;
      }
    }

    // Create/upsert the profile in DB
    const profileId = crypto.randomUUID();
    try {
      const [inserted] = await db
        .insert(profiles)
        .values({
          id: profileId,
          clerkUserId,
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
        // Profile already exists (silent conflict skip) — clean up any newly created Clerk user
        if (wasNewlyCreated) {
          try {
            await clerk.users.deleteUser(clerkUserId);
          } catch (deleteErr) {
            logError(deleteErr, {
              action: "bulkCreateUsers.rollbackClerkUser",
              extra: { email: row.email, clerkUserId },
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
      // Roll back the Clerk user only if we created it in this run
      if (wasNewlyCreated) {
        try {
          await clerk.users.deleteUser(clerkUserId);
        } catch (deleteErr) {
          logError(deleteErr, {
            action: "bulkCreateUsers.rollbackClerkUser",
            extra: { email: row.email, clerkUserId },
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

  // Invite/welcome email is handled by a third-party service; we only mark as invited.
  try {
    await db
      .update(profiles)
      .set({ invitedAt: new Date().toISOString() })
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
  } catch (updateError) {
    logError(updateError, { action: "sendInviteToMember.updateInvitedAt" });
  }

  invalidate.adminProfiles();

  return { success: true };
}
