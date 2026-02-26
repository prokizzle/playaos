"use server";

import { invalidate } from "@/lib/cache";
import type { ImportRow } from "@/lib/csv/parse";
import { logError } from "@/lib/errors/logger";
import { createClient, createServiceClient } from "@/lib/supabase/server";

export async function validateImportEmails(emails: string[]): Promise<{ duplicates: string[] } | { error: string }> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  const supabase = createServiceClient();

  const { data, error } = await supabase.from("profiles").select("email").in("email", emails);

  if (error) return { error: error.message };

  const duplicates = (data ?? []).map((row) => row.email as string);

  return { duplicates };
}

export async function bulkCreateUsers(
  rows: ImportRow[],
): Promise<{ created: number; failed: number; errors: string[] } | { error: string }> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) return { error: "Not authenticated" };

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
    const { error: updateError } = await supabase
      .from("profiles")
      .update({
        name: row.name,
        phone: row.phone ?? null,
        playa_name: row.playa_name ?? null,
        attending_this_year: row.attending_this_year ?? null,
        role: row.role,
        status: row.status,
      })
      .eq("id", newUser.user.id);

    if (updateError) {
      logError(updateError.message, { action: "bulkCreateUsers.updateProfile", extra: { email: row.email } });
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
  const supabase = createServiceClient();

  const { count, error } = await supabase
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .is("invited_at", null)
    .in("status", INVITABLE_STATUSES);

  if (error) {
    logError(error, { action: "getUninvitedCount" });
    return 0;
  }

  return count ?? 0;
}

export async function getUninvitedMembers(): Promise<{ id: string; name: string; email: string }[]> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) return [];

  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("profiles")
    .select("id, name, email")
    .is("invited_at", null)
    .in("status", INVITABLE_STATUSES)
    .order("name");

  if (error) {
    logError(error, { action: "getUninvitedMembers" });
    return [];
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    name: (row.name as string) ?? "Unknown",
    email: row.email as string,
  }));
}

export async function sendInviteBroadcast(): Promise<{ sent: number; failed: number; error?: string }> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) return { sent: 0, failed: 0, error: "Not authenticated" };

  const supabase = createServiceClient();

  const { data: members, error: queryError } = await supabase
    .from("profiles")
    .select("id, name, email")
    .is("invited_at", null)
    .in("status", INVITABLE_STATUSES);

  if (queryError) return { sent: 0, failed: 0, error: queryError.message };
  if (!members || members.length === 0) return { sent: 0, failed: 0, error: "No uninvited members found" };

  // Bulk email is handled by a third-party service; we only mark as invited.
  const ids = members.map((m) => m.id);
  const { error: updateError } = await supabase
    .from("profiles")
    .update({ invited_at: new Date().toISOString() } as never)
    .in("id", ids);

  if (updateError) {
    logError(updateError, { action: "sendInviteBroadcast.updateInvitedAt" });
  }

  invalidate.adminProfiles();

  return { sent: members.length, failed: 0 };
}

export async function sendInviteToMember(userId: string): Promise<{ success: boolean; error?: string }> {
  const authClient = await createClient();
  const {
    data: { user },
  } = await authClient.auth.getUser();

  if (!user) return { success: false, error: "Not authenticated" };

  const supabase = createServiceClient();

  const { data: profile, error: fetchError } = await supabase
    .from("profiles")
    .select("id, name, email, invited_at")
    .eq("id", userId)
    .single();

  if (fetchError || !profile) return { success: false, error: "Profile not found" };
  if (profile.invited_at) return { success: false, error: "Member has already been invited" };

  // Invite/welcome email is handled by a third-party service; we only mark as invited.
  const { error: updateError } = await supabase
    .from("profiles")
    .update({ invited_at: new Date().toISOString() } as never)
    .eq("id", userId);

  if (updateError) {
    logError(updateError, { action: "sendInviteToMember.updateInvitedAt" });
  }

  invalidate.adminProfiles();

  return { success: true };
}
