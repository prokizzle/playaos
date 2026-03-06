"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import type { ImportRow } from "@/lib/csv/parse";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

export async function validateImportEmails(emails: string[]): Promise<{ duplicates: string[] } | { error: string }> {
  const { orgId } = await requireOrgContext();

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
  const { orgId } = await requireOrgContext();

  // Supabase auth admin is still needed for user creation
  const supabase = createServiceClient();

  let created = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const row of rows) {
    const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
      email: row.email,
      email_confirm: true,
      user_metadata: { name: row.name },
    });

    if (createError || !newUser?.user) {
      failed++;
      errors.push(`${row.email}: ${createError?.message ?? "unknown error"}`);
      continue;
    }

    // Update the auto-created profile with extra fields
    // Split name into first/last since `name` is a generated column
    const nameParts = (row.name ?? "").trim().split(/\s+/);
    const firstName = nameParts[0] ?? "";
    const lastName = nameParts.slice(1).join(" ");
    try {
      await db
        .update(profiles)
        .set({
          firstName,
          lastName,
          phone: row.phone ?? null,
          playaName: row.playa_name ?? null,
          role: row.role,
          status: row.status,
        })
        .where(and(eq(profiles.id, newUser.user.id), eq(profiles.orgId, orgId)));
    } catch (updateError) {
      logError((updateError as Error).message, {
        action: "bulkCreateUsers.updateProfile",
        extra: { email: row.email },
      });
    }

    created++;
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

export async function getUninvitedCount(): Promise<number> {
  const { orgId } = await requireOrgContext();

  try {
    const result = await db.query.profiles.findMany({
      where: and(eq(profiles.orgId, orgId), isNull(profiles.invitedAt), inArray(profiles.status, INVITABLE_STATUSES)),
      columns: { id: true },
    });

    return result.length;
  } catch (error) {
    logError(error, { action: "getUninvitedCount" });
    return 0;
  }
}

export async function getUninvitedMembers(): Promise<{ id: string; name: string; email: string }[]> {
  const { orgId } = await requireOrgContext();

  try {
    const data = await db.query.profiles.findMany({
      where: and(eq(profiles.orgId, orgId), isNull(profiles.invitedAt), inArray(profiles.status, INVITABLE_STATUSES)),
      columns: { id: true, name: true, email: true },
      orderBy: [profiles.name],
    });

    return data.map((row) => ({
      id: row.id,
      name: (row.name as string) ?? "Unknown",
      email: row.email,
    }));
  } catch (error) {
    logError(error, { action: "getUninvitedMembers" });
    return [];
  }
}

export async function sendInviteBroadcast(): Promise<{ sent: number; failed: number; error?: string }> {
  const { orgId } = await requireOrgContext();

  try {
    const members = await db.query.profiles.findMany({
      where: and(eq(profiles.orgId, orgId), isNull(profiles.invitedAt), inArray(profiles.status, INVITABLE_STATUSES)),
      columns: { id: true, name: true, email: true },
    });

    if (members.length === 0) return { sent: 0, failed: 0, error: "No uninvited members found" };

    // Bulk email is handled by a third-party service; we only mark as invited.
    const ids = members.map((m) => m.id);
    try {
      await db
        .update(profiles)
        .set({ invitedAt: new Date().toISOString() })
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, ids)));
    } catch (updateError) {
      logError(updateError, { action: "sendInviteBroadcast.updateInvitedAt" });
    }

    invalidate.adminProfiles();

    return { sent: members.length, failed: 0 };
  } catch (error) {
    return { sent: 0, failed: 0, error: (error as Error).message };
  }
}

export async function sendInviteToMember(userId: string): Promise<{ success: boolean; error?: string }> {
  const { orgId } = await requireOrgContext();

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
    columns: { id: true, name: true, email: true, invitedAt: true },
  });

  if (!profile) return { success: false, error: "Profile not found" };
  if (profile.invitedAt) return { success: false, error: "Member has already been invited" };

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
